import { weekdayOf } from '@/lib/date'
import type { ExportSession } from './exportData'
import { studiedDays, weekOf } from './frequency'
import { buildReport, deletionScope } from './report'
import { clearCachedFiles } from './localFiles'
import { clearPendingUploads, discardFiles, fileVersion, getStorageUsage, openFile, replaceFile } from './materialFiles'
import { clearOffline, offlineEnabled } from './offline'
import { clearPlaces, syncPlaces, type ViewingPlace } from './places'
import { markSections } from './progress'
import type { AuthRepository, PlannerRepository } from './repository'
import { db, owner, result } from './supabaseClient'
import type {
  AiChat, AiChatMessage, AiPlan, AiPlanReason, AiPlanStatus, ArchivePeriod, BaekjoonProblem, CodingSettings, ExternalSolve, FixedEvent, KeptRecord, Material, NewTask, PlanMove, ProblemAttempt, ProblemLink, ProblemSearch, Project, Settings, SolvedAccount, SolvedReason, SolvedSync, StudyTask, Subject,
} from './types'

const select = 'id,name,startDate,endDate,status,availableMinutes,dayLimits,autoReplan,dailyProblemMinimum'
const defaults: Settings = { notifications: { exam: true, schedule: true, missed: true, replan: true }, restWeekdays: [], restDates: [] }
const settingsFields = 'notifications,restWeekdays,restDates'
const today = () => new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const taskFields = 'id,subjectId,materialId,sectionId,date,startTime,title,scope,plannedMinutes,studiedSeconds,done,doneOn,loggedSeconds,locked,repeatId'
const materialFields = 'id,subjectId,kind,title,source,unit,total,completed,sections,content'
const keptFields = 'id,subjectId,title,scope,date,startTime,plannedMinutes,studiedSeconds,loggedSeconds,done,doneOn,sessions,deletedAt'
const problemFields = 'number,solvedId,label,link,title,difficulty,category,url,solvedOn,solvedSynced,level,tags,kind,assignedFor,taskId'
const solveFields = 'problemId,subId,number,title,label,link,level,solvedOn'
/** 푼 날짜를 아는 것과, 목록에서만 알아 날짜와 취소 기록이 모두 없는 것. 취소된 풀이는 뺀다. */
const isSolved = 'solvedOn.not.is.null,clearedAt.is.null'
const attemptFields = 'id,number,result,triedOn,createdAt'
const codingFields = 'subjectId,language,currentLevel,useTier,targetLevel,mode,tags,minutes,startTime,levelSetAt'
const archiveFields = 'id,projectId,subjectId,startedAt,endedAt,recordedAt'
const eventFields = 'id,title,date,startTime,endTime,repeatId'
const subjectFields = 'id,projectId,name,goal,currentLevel,examDate,priority,minimumFrequency,note,color,shape,archivedAt'

function task(row: Omit<StudyTask, 'materialId'> & { materialId: string | null }): StudyTask {
  return { ...row, materialId: row.materialId ?? undefined }
}

async function page<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const rows: T[] = []
  for (let offset = 0; ; offset += 500) {
    const next = result(await read(offset, offset + 499)) ?? []
    rows.push(...next)
    if (next.length < 500) return rows
  }
}

/** AI 계획은 모두 이 함수를 거친다. Cloudflare 토큰은 서버에만 있다. */
async function studyPlan<T extends { reason: AiPlanReason | null }>(body: Record<string, unknown>): Promise<T | { reason: 'unavailable' | 'timeout' }> {
  // 서버는 대화 45초, 전체 계획 120초에 먼저 멈춘다. 서버의 답마저 오지 않을 때를 위한 시간이다.
  const { data, error } = await db().functions.invoke<T>('study-plan', { body, timeout: body.action === 'chat' ? 60_000 : 150_000 })
  if (error?.context?.name === 'AbortError') return { reason: 'timeout' }
  return error || !data ? { reason: 'unavailable' } : data
}

/** 미리 본 뒤에 바뀌어 DB가 거절하면 changed다. 이때는 하나도 바뀌지 않았다. */
async function planChange(name: string, args: Record<string, unknown>): Promise<{ reason: AiPlanReason | null }> {
  const { error } = await db().rpc(name, args)
  return { reason: !error ? null : error.code === 'P0001' ? 'changed' : 'unavailable' }
}

/** solved.ac 요청은 모두 이 함수를 거친다. 로그인한 계정의 토큰만 서버가 쓴다. */
async function solvedAc<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().functions.invoke<T>('solved-ac', { body })
  if (error || !data) throw new Error('solved.ac에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.')
  return data
}

const restDay = (settings: Settings) => (date: string) => settings.restDates.includes(date) || settings.restWeekdays.includes(weekdayOf(date))

/** 공부한 시간을 셀 때 읽는 것. 일정, 끝난 타이머 구간, 지운 일정의 기록 */
async function studyRecords(projectId: string) {
  const [tasks, sessions, kept] = await Promise.all([
    supabaseRepository.listTasks(projectId, '0001-01-01', '9999-12-31'),
    page((from, to) => db().from('study_sessions').select('taskId:task_id,startedAt:started_at,endedAt:ended_at,creditedSeconds:credited_seconds,study_tasks!inner(subjects!inner(projectId))')
      .eq('study_tasks.subjects.projectId', projectId).eq('kind', 'study').not('ended_at', 'is', null).order('id').range(from, to)),
    supabaseRepository.listKeptRecords(projectId),
  ])
  return { tasks, sessions, kept }
}

const listArchivePeriods = () => page<ArchivePeriod>((from, to) => db().from('archive_periods').select(archiveFields).order('recordedAt').order('id').range(from, to))

const storedContent = async (id: string) =>
  result(await db().from('materials').select('id,content').eq('id', id).single()) as Pick<Material, 'id' | 'content'>

export async function currentProject(projectsRequest: Promise<Project[]>) {
  const [projects, settings] = await Promise.all([
    projectsRequest,
    db().from('planner_settings').select('current_project').maybeSingle(),
  ])
  const preferred = result(settings)?.current_project
  return projects.find((item) => item.id === preferred) ?? projects.find((item) => item.status === 'active') ?? projects[0] ?? null
}

export const supabaseRepository: PlannerRepository = {
  getToday: async () => today(),
  listProjects: () => page((from, to) => db().from('projects').select(select).order('id').range(from, to)),
  async getCurrentProject() {
    const project = await currentProject(supabaseRepository.listProjects())
    if (!project) throw new Error('첫 프로젝트를 만들어 주세요.')
    return project
  },
  async setCurrentProject(id) {
    const project = result(await db().from('projects').select(select).eq('id', id).single())
    result(await db().from('planner_settings').upsert({ owner: await owner(), current_project: id }))
    return project!
  },
  async createProject(input) {
    return result(await db().from('projects').insert(input).select(select).single())!
  },
  async updateProject(id, patch) {
    return result(await db().from('projects').update(patch).eq('id', id).select(select).single())!
  },
  async deleteProject(id) {
    const files = await page<Pick<Material, 'id' | 'content'>>((from, to) => db().from('materials').select('id,content,subjects!inner(projectId)')
      .eq('subjects.projectId', id).order('id').range(from, to))
    result(await db().rpc('delete_project', { project_id: id }))
    await discardFiles(files).catch(() => {})
  },
  async getDeletionScope(projectId, subjectId) {
    const [subjects, tasks, materials, kept, problems] = await Promise.all([
      supabaseRepository.listSubjects(projectId),
      supabaseRepository.listTasks(projectId, '0001-01-01', '9999-12-31'),
      supabaseRepository.listMaterials(projectId),
      supabaseRepository.listKeptRecords(projectId),
      subjectId ? [] : supabaseRepository.listProblems(projectId),
    ])
    return deletionScope({ subjects, tasks, materials, kept, problems: problems.length }, subjectId)
  },
  async listSubjects(projectId) {
    const [rows, tasks] = await Promise.all([
      page((from, to) => db().from('subjects').select(subjectFields).eq('projectId', projectId).order('id').range(from, to)),
      page((from, to) => db().from('study_tasks').select('subjectId,done,subjects!inner(projectId)')
        .eq('subjects.projectId', projectId).order('id').range(from, to)),
    ])
    const counts = new Map<string, { total: number; done: number }>()
    for (const entry of tasks) {
      const count = counts.get(entry.subjectId) ?? { total: 0, done: 0 }
      count.total++
      if (entry.done) count.done++
      counts.set(entry.subjectId, count)
    }
    return rows.map((row) => {
      const count = counts.get(row.id)
      return { ...row, progress: count ? count.done / count.total : 0 } as Subject
    })
  },
  async createSubject(projectId, input) {
    const row = result(await db().from('subjects').insert({ ...input, projectId }).select(subjectFields).single())
    return { ...row!, progress: 0 } as Subject
  },
  async updateSubject(id, patch) {
    const row = result(await db().from('subjects').update(patch).eq('id', id).select(subjectFields).single())!
    return (await supabaseRepository.listSubjects(row.projectId)).find((subject) => subject.id === id)!
  },
  async deleteSubject(id) {
    const files = await page<Pick<Material, 'id' | 'content'>>((from, to) => db().from('materials').select('id,content')
      .eq('subjectId', id).order('id').range(from, to))
    result(await db().from('subjects').delete().eq('id', id).select('id').single())
    await discardFiles(files).catch(() => {})
  },
  async listTasks(projectId, start, end) {
    const rows = await page((from, to) => db().from('study_tasks').select(`${taskFields},subjects!inner(projectId)`)
      .eq('subjects.projectId', projectId).gte('date', start).lte('date', end).order('date').order('startTime').order('id').range(from, to))
    return rows.map(({ subjects: _subject, ...row }) => task(row))
  },
  async createTask(input) {
    return task(result(await db().from('study_tasks').insert(input).select(taskFields).single())!)
  },
  async updateTask(id, patch) {
    const changes = { ...patch }
    if ('materialId' in patch) Object.assign(changes, { materialId: patch.materialId ?? null })
    if ('sectionId' in patch) Object.assign(changes, { sectionId: patch.sectionId ?? null })
    return task(result(await db().from('study_tasks').update(changes).eq('id', id).select(taskFields).single())!)
  },
  async deleteTask(id) {
    result(await db().from('study_tasks').delete().eq('id', id).select('id').single())
  },
  async listKeptRecords(projectId) {
    const rows = await page((from, to) => db().from('deleted_task_records').select(`${keptFields},subjects!inner(projectId)`)
      .eq('subjects.projectId', projectId).order('id').range(from, to))
    return rows.map(({ subjects: _subject, ...row }) => row as KeptRecord)
  },
  async createRepeatedTasks(projectId, input, dates) {
    result(await db().rpc('create_repeated_tasks', { project_id: projectId, entries: dates.map((date) => ({ ...input, date })) }))
  },
  async getRepeatGuards(projectId, repeatId) {
    const [sessions, revisions] = await Promise.all([
      page<{ task_id: string }>((from, to) => db().from('study_sessions').select('task_id,study_tasks!inner(repeatId)').eq('study_tasks.repeatId', repeatId).order('id').range(from, to)),
      page<{ kind: string; task_ids: string[]; moves: PlanMove[] }>((from, to) => db().from('plan_revisions').select('kind,task_ids,moves').eq('project_id', projectId).in('kind', ['replan', 'chat']).is('restored_at', null)
        .order('id').range(from, to)),
    ])
    return { recorded: sessions.map((s) => s.task_id), replanned: revisions.flatMap((r) => (r.kind === 'chat' ? r.moves.map((m) => m.id) : r.task_ids)) }
  },
  async changeRepeatedTasks(projectId, targets, change) {
    result(await db().rpc('change_repeated_tasks', { project_id: projectId, targets, change, today: today() }))
  },
  async addStudyTime(id, seconds) {
    return task(result(await db().rpc('add_study_time', { task_id: id, seconds }).select(taskFields).single())!)
  },
  listFixedEvents: (start, end) => page<FixedEvent>((from, to) => db().from('personal_events').select(eventFields)
    .gte('date', start).lte('date', end).order('date').order('startTime').order('id').range(from, to)),
  async createFixedEvents(input, dates) {
    const repeatId = dates.length > 1 ? crypto.randomUUID() : null
    result(await db().from('personal_events').insert(dates.map((date) => ({ ...input, date, repeatId }))))
  },
  async updateFixedEvent(id, patch) {
    return result(await db().from('personal_events').update(patch).eq('id', id).select(eventFields).single())!
  },
  async deleteFixedEvent(id) {
    result(await db().from('personal_events').delete().eq('id', id).select('id').single())
  },
  async changeRepeatedEvents(targets, change) {
    result(await db().rpc('change_repeated_events', { targets, change }))
  },
  async listMaterials(projectId) {
    const [rows, completed] = await Promise.all([
      page((from, to) => db().from('materials').select(`${materialFields},subjects!inner(projectId)`)
        .eq('subjects.projectId', projectId).order('id').range(from, to)),
      page((from, to) => db().from('study_tasks').select('materialId,sectionId,subjects!inner(projectId)')
        .eq('subjects.projectId', projectId).eq('done', true).not('sectionId', 'is', null).order('id').range(from, to)),
    ])
    const byMaterial = new Map<string, Set<string>>()
    for (const row of completed) {
      if (!byMaterial.has(row.materialId)) byMaterial.set(row.materialId, new Set())
      byMaterial.get(row.materialId)!.add(row.sectionId)
    }
    return rows.map(({ subjects: _subject, ...row }) => ({
      ...row,
      completedByTask: [...(byMaterial.get(row.id) ?? [])],
    }) as Material)
  },
  async createMaterial(input) {
    return result(await db().from('materials').insert(input).select(materialFields).single()) as Material
  },
  async updateMaterial(id, patch) {
    const previous = 'content' in patch ? await storedContent(id) : null
    const saved = result(await db().from('materials').update(patch).eq('id', id).select(materialFields).single()) as Material
    if (previous?.content?.type === 'file' && saved.content?.type !== 'file') await discardFiles([previous]).catch(() => {})
    return saved
  },
  async setSectionsDone(id, sectionIds, done) {
    const now = result(await db().from('materials').select(materialFields).eq('id', id).single()) as Material
    return result(await db().from('materials').update(markSections(now, sectionIds, done)).eq('id', id).select(materialFields).single()) as Material
  },
  async deleteMaterial(id) {
    const previous = await storedContent(id)
    result(await db().from('materials').delete().eq('id', id).select('id').single())
    await discardFiles([previous]).catch(() => {})
  },
  async setMaterialFile(id, file, options = {}) {
    return replaceFile(await storedContent(id), file, options, async (content) =>
      result(await db().from('materials').update({ content }).eq('id', id).select(materialFields).single()) as Material)
  },
  getMaterialFile: (material, options = {}) => openFile(material, options),
  async recordPdfPages({ id, content }, pages) {
    const { content: now } = await storedContent(id)
    if (now?.type !== 'file' || content?.type !== 'file' || fileVersion(now) !== fileVersion(content)) return
    result(await db().from('materials').update({ content: { ...now, pages } }).eq('id', id).select('id').single())
  },
  listPlaces: (materialId) => page<ViewingPlace>((from, to) => db().from('viewing_places').select('item,place,seenAt')
    .eq('materialId', materialId).order('item').range(from, to)),
  async savePlace(materialId, item, place, ageMs) {
    result(await db().rpc('save_viewing_place', { material_id: materialId, viewed_item: item, viewed_place: place, age_ms: Math.round(ageMs) }))
  },
  getStorageUsage,
  listProblems: (projectId) => page<BaekjoonProblem>((from, to) => db().from('baekjoon_problems').select(problemFields).eq('projectId', projectId)
    .order('number').range(from, to)),
  async saveProblem(projectId, data, number) {
    const table = db().from('baekjoon_problems')
    result(await (number === undefined
      ? table.insert({ projectId, ...data })
      : table.update(data).eq('projectId', projectId).eq('number', number)).select('number').single())
  },
  async deleteProblem(projectId, number) {
    result(await db().from('baekjoon_problems').delete().eq('projectId', projectId).eq('number', number).select('number').single())
  },
  async listKnownProblems() {
    const rows = await page<{ number: number }>((from, to) => db().from('baekjoon_problems').select('number').order('projectId').order('number').range(from, to))
    const solved = await page<{ number: number }>((from, to) => db().from('solved_solves').select('number').not('number', 'is', null).or(isSolved).order('number').range(from, to))
    return [...rows, ...solved].map((row) => row.number)
  },
  listAttempts: (projectId) => page<ProblemAttempt>((from, to) => db().from('baekjoon_attempts').select(attemptFields).eq('projectId', projectId)
    .order('createdAt').order('id').range(from, to)),
  async getCodingSettings(projectId) {
    return result(await db().from('coding_settings').select(codingFields).eq('projectId', projectId).maybeSingle()) as CodingSettings | null
  },
  async saveCodingSettings(projectId, settings, dailyProblemMinimum) {
    result(await db().from('coding_settings').upsert({ owner: await owner(), projectId, ...settings }))
    await supabaseRepository.updateProject(projectId, { dailyProblemMinimum })
  },
  async findProblems(queries) {
    return solvedAc<ProblemSearch>({ action: 'search', queries })
  },
  findProblemLinks: async (ids) => (await solvedAc<{ links?: ProblemLink[] }>({ action: 'links', ids })).links ?? [],
  async getSolvedAccount() {
    const [account, settings] = await Promise.all([
      db().from('solved_accounts').select('handle,tier,tierAt,rating,solvedCount,tagSolved,syncedAt').maybeSingle(),
      db().from('solved_settings').select('autoSync,startedOn').maybeSingle(),
    ])
    const [found, own] = [result(account), result(settings)]
    return found && own ? { ...found, ...own } as SolvedAccount : null
  },
  listExternalSolves: () => page<ExternalSolve>((from, to) => db().from('solved_solves').select(solveFields).or(isSolved)
    .order('solvedOn', { ascending: false, nullsFirst: false }).order('problemId').order('subId').range(from, to)),
  startSolvedConnect: (redirectUri, autoSync) => solvedAc<{ reason: SolvedReason | null; url?: string }>({ action: 'start', redirectUri, autoSync }),
  finishSolvedConnect: (code, state) => solvedAc<{ reason: SolvedReason | null }>({ action: 'finish', code, state }),
  syncSolved: () => solvedAc<SolvedSync>({ action: 'sync' }),
  async setSolvedAutoSync(autoSync) {
    result(await db().from('solved_settings').update({ autoSync }).eq('owner', await owner()).select('autoSync').single())
  },
  async disconnectSolved() {
    const { reason, revoked } = await solvedAc<{ reason: SolvedReason | null; revoked?: boolean }>({ action: 'disconnect' })
    if (reason) throw new Error(reason)
    return { revoked: revoked === true }
  },
  async assignProblems(projectId, entries) {
    result(await db().rpc('assign_problems', { project_id: projectId, entries }))
  },
  async recordProblemResult(projectId, number, outcome, triedOn, loggedSeconds) {
    result(await db().rpc('record_problem_result', { project_id: projectId, problem_number: number, outcome, tried_on: triedOn, logged_seconds: loggedSeconds }))
  },
  async removeProblemResult(_projectId, attemptId) {
    result(await db().rpc('remove_problem_result', { attempt_id: attemptId }))
  },
  async getReport(projectId, period) {
    const [records, subjects, settings, project, archivePeriods, revisions] = await Promise.all([
      studyRecords(projectId),
      page((from, to) => db().from('subjects').select('id,archivedAt,minimumFrequency').eq('projectId', projectId).order('id').range(from, to)),
      supabaseRepository.getSettings(),
      db().from('projects').select('id,status').eq('id', projectId).single(),
      listArchivePeriods(),
      page<{ moves: PlanMove[] }>((from, to) => db().from('plan_revisions').select('moves').eq('project_id', projectId).in('kind', ['replan', 'chat']).is('restored_at', null)
        .order('created_at').order('id').range(from, to)),
    ])
    return buildReport({
      ...records, period, today: today(), subjects, project: result(project)!, isRest: restDay(settings), archivePeriods, moves: revisions.flatMap((r) => r.moves),
    })
  },
  async getWeeklyFrequency(projectId) {
    const [{ tasks, sessions, kept }, subjects, settings, project] = await Promise.all([
      studyRecords(projectId),
      page((from, to) => db().from('subjects').select('id,minimumFrequency').eq('projectId', projectId).is('archivedAt', null).order('id').range(from, to)),
      supabaseRepository.getSettings(),
      db().from('projects').select('status').eq('id', projectId).single(),
    ])
    if (result(project)!.status !== 'active') return []
    const studied = studiedDays(tasks, sessions, kept)
    return subjects.map((s) => weekOf(s, studied.get(s.id), today(), restDay(settings)))
  },
  async getExportSource() {
    const [projects, subjects, tasks, fixedEvents, materials, problems, attempts, codingSettings, sessions, kept, archivePeriods, settings, current, externalSolves] = await Promise.all([
      supabaseRepository.listProjects(),
      page<Omit<Subject, 'progress'>>((from, to) => db().from('subjects').select(subjectFields).order('id').range(from, to)),
      page((from, to) => db().from('study_tasks').select(taskFields).order('date').order('startTime').order('id').range(from, to)),
      supabaseRepository.listFixedEvents('0001-01-01', '9999-12-31'),
      page<Omit<Material, 'completedByTask'>>((from, to) => db().from('materials').select(materialFields).order('id').range(from, to)),
      page<BaekjoonProblem & { projectId: string }>((from, to) => db().from('baekjoon_problems').select(`projectId,${problemFields}`)
        .order('projectId').order('number').range(from, to)),
      page<ProblemAttempt & { projectId: string }>((from, to) => db().from('baekjoon_attempts').select(`projectId,${attemptFields}`).order('createdAt').order('id').range(from, to)),
      page<CodingSettings & { projectId: string }>((from, to) => db().from('coding_settings').select(`projectId,${codingFields}`).order('projectId').range(from, to)),
      page<ExportSession>((from, to) => db().from('study_sessions')
        .select('id,taskId:task_id,kind,startedAt:started_at,endedAt:ended_at,creditedSeconds:credited_seconds').order('started_at').order('id').range(from, to)),
      page<KeptRecord>((from, to) => db().from('deleted_task_records').select(keptFields).order('id').range(from, to)),
      listArchivePeriods(),
      supabaseRepository.getSettings(),
      db().from('planner_settings').select('current_project').maybeSingle(),
      supabaseRepository.listExternalSolves(),
    ])
    return {
      currentProjectId: result(current)?.current_project ?? null,
      projects, subjects, tasks: tasks.map(task), fixedEvents, materials, problems, attempts, codingSettings, externalSolves, sessions, kept, archivePeriods, settings,
    }
  },
  async getSettings() {
    return result(await db().from('planner_settings').select(settingsFields).maybeSingle()) ?? defaults
  },
  async updateSettings(patch) {
    return result(await db().from('planner_settings').upsert({ owner: await owner(), ...patch }).select(settingsFields).single())!
  },
  getAiConnection: async () => ({ provider: 'chatgpt', status: 'unavailable' }),
  listExampleRequests: async () => [],
  async listPlanHistory() {
    const rows = await page((from, to) => db().from('plan_revisions').select('id,created_at,task_ids,kind,source,restored_at,label,messageId')
      .order('created_at', { ascending: false }).order('id').range(from, to))
    return rows.map((row) => ({
      id: row.id,
      date: new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(row.created_at)),
      request: row.kind === 'chat' ? `${row.label}${row.restored_at ? ' (되돌림)' : ''}` : row.restored_at ? '미완료 일정 재조정 복구됨' : row.kind === 'replan' ? '미완료 일정 재조정' : row.source === 'ai' ? 'AI로 만든 계획' : 'JSON 계획 가져오기',
      changeCount: row.task_ids.length,
      result: 'approved',
      source: row.source === 'ai' ? 'ai' : 'import',
      canRestore: row.kind === 'replan' && !row.restored_at,
      messageId: row.messageId ?? undefined,
      canUndo: row.kind === 'chat' && !row.restored_at,
    }))
  },
  async getAiPlanStatus() {
    return { used: 0, ...await studyPlan<AiPlanStatus>({ action: 'status' }) }
  },
  createAiPlan: (projectId, request) => studyPlan<{ reason: AiPlanReason | null; plan?: AiPlan; used?: number }>({ action: 'create', projectId, ...request }),
  saveAiPlan: (projectId, request, entries) => studyPlan<{ reason: AiPlanReason | null }>({ action: 'save', projectId, ...request, entries }),
  listChats: (projectId) => page<AiChat>((from, to) => db().from('ai_chats').select('id,title,updatedAt,memory').eq('projectId', projectId)
    .order('updatedAt', { ascending: false }).order('id').range(from, to)),
  listChatMessages: (chatId) => page<AiChatMessage>((from, to) => db().from('ai_chat_messages').select('id,role,text,detail,status').eq('chatId', chatId).order('seq').range(from, to)),
  async deleteChat(chatId) {
    result(await db().from('ai_chats').delete().eq('id', chatId))
  },
  sendChat: (projectId, input) => studyPlan<{ reason: AiPlanReason | null; chatId?: string; used?: number }>({ action: 'chat', projectId, ...input }),
  applyPlanChange: (messageId, today) => planChange('apply_plan_change', { message_id: messageId, today }),
  async dismissPlanChange(messageId) {
    result(await db().rpc('dismiss_plan_change', { message_id: messageId }))
  },
  recalculatePlanChange: (messageId, weight) => studyPlan<{ reason: AiPlanReason | null }>({ action: 'recalculate', messageId, ...weight }),
  undoPlanChange: (historyId) => planChange('undo_plan_change', { revision_id: historyId }),
  requestProposal: async () => { throw new Error('공식 ChatGPT 연결이 필요해요.') },
  resolveProposal: async () => { throw new Error('승인할 제안이 없어요.') },
}

export async function listOtherDayTasks(projectId: string, start: string, end: string, today: string) {
  const rows = await page((from, to) => db().from('study_tasks').select(`${taskFields},subjects!inner(projectId)`)
    .eq('subjects.projectId', projectId).gte('date', start).lte('date', end).neq('date', today)
    .or(`done.eq.false,doneOn.eq.${today}`).order('date').order('startTime').order('id').range(from, to))
  return rows.map(({ subjects: _subject, ...row }) => task(row))
}

export const supabaseAuthRepository: AuthRepository = {
  async getAccount() {
    const session = result(await db().auth.getSession()).session
    if (!session) return null
    const user = !navigator.onLine && offlineEnabled(session.user.id) ? session.user : result(await db().auth.getUser()).user
    return user ? { id: user.id, name: user.user_metadata.name ?? user.user_metadata.full_name ?? '', email: user.email ?? '' } : null
  },
  async signInWithGoogle({ chooseAccount } = {}) {
    result(await db().auth.signInWithOAuth({
      provider: 'google', options: { redirectTo: window.location.origin, queryParams: chooseAccount ? { prompt: 'select_account' } : undefined },
    }))
  },
  async signOut() {
    const { data } = await db().auth.getSession()
    try {
      const registration = await navigator.serviceWorker.getRegistration()
      const subscription = await registration?.pushManager?.getSubscription()
      if (subscription) {
        await db().from('push_subscriptions').delete().eq('endpoint', subscription.endpoint)
        await subscription.unsubscribe()
      }
    } catch { /* Unsupported or expired push registration does not block account logout. */ }
    // 로그아웃 도중 창을 닫아도 파일 사본이 남지 않도록 먼저 지운다.
    if (data.session) {
      await clearCachedFiles(data.session.user.id).catch(() => {})
      clearPendingUploads(data.session.user.id)
      const local = { store: localStorage, account: data.session.user.id }
      await syncPlaces(local, supabaseRepository.savePlace).catch(() => {})
      clearPlaces(local)
    }
    const { error } = await db().auth.signOut()
    if (error) throw error
    if (data.session) clearOffline(data.session.user.id)
  },
}

export async function importStudyPlan(projectId: string, tasks: NewTask[], dailyMinutes: number, from: string, to: string, replaceIds: string[] = []) {
  result(await db().rpc('apply_study_plan', {
    project_id: projectId, entries: tasks, daily_minutes: dailyMinutes, from_date: from, to_date: to, replace_ids: replaceIds,
  }))
}

export async function getRunningTimer() {
  const row = result(await db().from('study_sessions').select('task_id,started_at,kind').is('ended_at', null).maybeSingle())
  return row ? { taskId: row.task_id as string, startedAt: Date.parse(row.started_at), isBreak: row.kind === 'break' } : null
}

export async function controlTimer(action: 'start' | 'pause' | 'break', taskId: string) {
  result(await db().rpc('control_study_timer', { action, task: taskId }))
}

export const listTimerRecords = (taskId: string) => page((from, to) => db().from('study_sessions')
  .select('id,kind,started_at,ended_at,credited_seconds').eq('task_id', taskId).not('ended_at', 'is', null)
  .order('started_at', { ascending: false }).order('id').range(from, to))

export async function correctTimerRecord(id: string, seconds: number, previous: number) {
  result(await db().rpc('correct_study_session', { session_id: id, seconds, expected_seconds: previous }))
}

export async function replanMissedTasks(projectId: string, date: string): Promise<{ moved: number; unplaced: number }> {
  return result(await db().rpc('replan_missed_tasks', { project_id: projectId, today: date }))
}

export async function restoreReplan(id: string) {
  result(await db().rpc('restore_replan', { revision_id: id }))
}

export async function syncTaskCompletion(taskId: string, date: string) {
  const row = result(await db().from('study_tasks').update({ done: true, doneOn: date, loggedSeconds: 0 })
    .eq('id', taskId).eq('done', false).select('id').maybeSingle())
  if (row) return true
  const existing = result(await db().from('study_tasks').select('done').eq('id', taskId).maybeSingle())
  return Boolean(existing?.done)
}

export async function getPushPreference(endpoint: string) {
  return result(await db().from('push_subscriptions').select('daily_time,weekly').eq('endpoint', endpoint).maybeSingle())
}

export async function savePushPreference(subscription: PushSubscription, dailyTime: string, weekly: boolean) {
  const payload = subscription.toJSON()
  result(await db().from('push_subscriptions').upsert({
    endpoint: subscription.endpoint, p256dh: payload.keys?.p256dh, auth_key: payload.keys?.auth,
    time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    daily_time: dailyTime, weekly,
  }))
}

export async function removePushPreference(endpoint: string) {
  result(await db().from('push_subscriptions').delete().eq('endpoint', endpoint))
}
