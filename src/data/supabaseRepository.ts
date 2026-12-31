import { createClient } from '@supabase/supabase-js'
import { addDays, daysBetween, weekdayOf } from '@/lib/date'
import { buildReport } from './report'
import type { AuthRepository, PlannerRepository } from './repository'
import type { FixedEvent, Material, NewTask, Settings, StudyTask, Subject } from './types'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
const client = url && key ? createClient(url, key, { auth: { flowType: 'pkce' } }) : null
const db = () => {
  if (!client) throw new Error('Supabase URL과 공개 키를 설정해 주세요.')
  return client
}

function result<T extends { data: unknown; error: { message: string } | null }>({ data, error }: T): T['data'] {
  if (error) throw new Error(error.message)
  return data
}

const select = 'id,name,startDate,endDate,status,availableMinutes,autoReplan'
const defaults: Settings = { notifications: { exam: true, schedule: true, missed: true, replan: true }, restWeekdays: [], restDates: [] }
const settingsFields = 'notifications,restWeekdays,restDates'
const today = () => new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const taskFields = 'id,subjectId,materialId,date,startTime,title,scope,plannedMinutes,studiedSeconds,done,doneOn,loggedSeconds,locked'
const materialFields = 'id,subjectId,kind,title,source,unit,total,completed,sections,content'
const eventFields = 'id,title,date,startTime,endTime,repeatId'
const subjectFields = 'id,projectId,name,goal,currentLevel,examDate,priority,minimumFrequency,note,color,shape'

async function owner() {
  const { user } = result(await db().auth.getUser())
  if (!user) throw new Error('로그인이 필요해요.')
  return user.id
}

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

export const supabaseRepository: PlannerRepository = {
  getToday: async () => today(),
  listProjects: () => page((from, to) => db().from('projects').select(select).order('id').range(from, to)),
  async getCurrentProject() {
    const [projects, settings] = await Promise.all([
      supabaseRepository.listProjects(),
      db().from('planner_settings').select('current_project').maybeSingle(),
    ])
    const preferred = result(settings)?.current_project
    const project = projects.find((item) => item.id === preferred) ?? projects.find((item) => item.status === 'active') ?? projects[0]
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
    result(await db().rpc('delete_project', { project_id: id }))
  },
  async listSubjects(projectId) {
    const [rows, tasks] = await Promise.all([
      page((from, to) => db().from('subjects').select(subjectFields).eq('projectId', projectId).order('id').range(from, to)),
      supabaseRepository.listTasks(projectId, '0001-01-01', '9999-12-31'),
    ])
    return rows.map((row) => {
      const entries = tasks.filter((entry) => entry.subjectId === row.id)
      return { ...row, progress: entries.length ? entries.filter((entry) => entry.done).length / entries.length : 0 } as Subject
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
    result(await db().from('subjects').delete().eq('id', id).select('id').single())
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
    return task(result(await db().from('study_tasks').update(changes).eq('id', id).select(taskFields).single())!)
  },
  async deleteTask(id) {
    result(await db().from('study_tasks').delete().eq('id', id).select('id').single())
  },
  async addStudyTime(id, seconds) {
    return task(result(await db().rpc('add_study_time', { task_id: id, seconds }).select(taskFields).single())!)
  },
  listFixedEvents: (start, end) => page<FixedEvent>((from, to) => db().from('personal_events').select(eventFields)
    .gte('date', start).lte('date', end).order('date').order('startTime').order('id').range(from, to)),
  async createFixedEvent(input, end) {
    const weeks = end ? Math.floor(daysBetween(input.date, end) / 7) : 0
    if (weeks < 0 || weeks > 260) throw new Error('반복 일정은 최대 5년까지 등록할 수 있어요.')
    const repeatId = weeks ? crypto.randomUUID() : null
    const events = Array.from({ length: weeks + 1 }, (_, index) => ({ ...input, date: addDays(input.date, index * 7), repeatId }))
    result(await db().from('personal_events').insert(events))
  },
  async updateFixedEvent(id, patch) {
    return result(await db().from('personal_events').update(patch).eq('id', id).select(eventFields).single())!
  },
  async deleteFixedEvent(id, scope) {
    const event = result(await db().from('personal_events').select(eventFields).eq('id', id).single())!
    const request = db().from('personal_events').delete()
    result(await (scope === 'following' && event.repeatId
      ? request.eq('repeatId', event.repeatId).gte('date', event.date)
      : request.eq('id', id)))
  },
  async listMaterials(projectId) {
    const rows = await page((from, to) => db().from('materials').select(`${materialFields},subjects!inner(projectId)`)
      .eq('subjects.projectId', projectId).order('id').range(from, to))
    return rows.map(({ subjects: _subject, ...row }) => row as Material)
  },
  async createMaterial(input) {
    return result(await db().from('materials').insert(input).select(materialFields).single()) as Material
  },
  async updateMaterial(id, patch) {
    return result(await db().from('materials').update(patch).eq('id', id).select(materialFields).single()) as Material
  },
  async deleteMaterial(id) {
    result(await db().from('materials').delete().eq('id', id).select('id').single())
  },
  async setMaterialFile(id, file) {
    result(await db().from('materials').select('id').eq('id', id).single())
    const path = `${await owner()}/${id}`
    const bucket = db().storage.from('study-materials')
    result(await bucket.upload(path, file, { upsert: true, contentType: file.type }))
    return supabaseRepository.updateMaterial(id, { content: { type: 'file', name: file.name, mimeType: file.type } })
  },
  async getMaterialFile(id) {
    const material = result(await db().from('materials').select('content').eq('id', id).single())
    if (material?.content?.type !== 'file') throw new Error('등록된 파일이 없어요.')
    return result(await db().storage.from('study-materials').download(`${await owner()}/${id}`))!
  },
  async getReport(projectId, range) {
    const [tasks, subjects, settings, sessions] = await Promise.all([
      supabaseRepository.listTasks(projectId, '0001-01-01', '9999-12-31'),
      page((from, to) => db().from('subjects').select('id').eq('projectId', projectId).order('id').range(from, to)),
      supabaseRepository.getSettings(),
      page((from, to) => db().from('study_sessions').select('taskId:task_id,startedAt:started_at,endedAt:ended_at,study_tasks!inner(subjects!inner(projectId))')
        .eq('study_tasks.subjects.projectId', projectId).not('ended_at', 'is', null).order('id').range(from, to)),
    ])
    return buildReport(range, today(), tasks, subjects,
      (date) => settings.restDates.includes(date) || settings.restWeekdays.includes(weekdayOf(date)), sessions)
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
    const rows = await page((from, to) => db().from('plan_revisions').select('id,created_at,task_ids,kind,restored_at')
      .order('created_at', { ascending: false }).order('id').range(from, to))
    return rows.map((row) => ({
      id: row.id,
      date: new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(row.created_at)),
      request: row.restored_at ? '미완료 일정 재조정 복구됨' : row.kind === 'replan' ? '미완료 일정 재조정' : 'JSON 계획 가져오기',
      changeCount: row.task_ids.length,
      result: 'approved',
      source: 'import',
      canRestore: row.kind === 'replan' && !row.restored_at,
    }))
  },
  requestProposal: async () => { throw new Error('공식 ChatGPT 연결이 필요해요.') },
  resolveProposal: async () => { throw new Error('승인할 제안이 없어요.') },
}

export const supabaseAuthRepository: AuthRepository = {
  async getAccount() {
    const session = result(await db().auth.getSession()).session
    if (!session) return null
    const { user } = result(await db().auth.getUser())
    return user ? { name: user.user_metadata.name ?? user.user_metadata.full_name ?? '', email: user.email ?? '' } : null
  },
  async signInWithGoogle() {
    result(await db().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } }))
  },
  async signInWithEmail(email, password) {
    result(await db().auth.signInWithPassword({ email, password }))
  },
  async signUp({ name, email, password }) {
    result(await db().auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: window.location.origin } }))
  },
  async signOut() {
    const { error } = await db().auth.signOut()
    if (error) throw error
  },
}

export async function importStudyPlan(projectId: string, tasks: NewTask[], dailyMinutes: number) {
  result(await db().rpc('import_study_plan', { project_id: projectId, entries: tasks, daily_minutes: dailyMinutes }))
}

export async function getRunningTimer() {
  const row = result(await db().from('study_sessions').select('task_id,started_at').is('ended_at', null).maybeSingle())
  return row ? { taskId: row.task_id as string, startedAt: Date.parse(row.started_at) } : null
}

export async function controlTimer(action: 'start' | 'pause', taskId: string) {
  result(await db().rpc('control_study_timer', { action, task: taskId }))
}

export async function replanMissedTasks(projectId: string, date: string): Promise<{ moved: number; unplaced: number }> {
  return result(await db().rpc('replan_missed_tasks', { project_id: projectId, today: date }))
}

export async function restoreReplan(id: string) {
  result(await db().rpc('restore_replan', { revision_id: id }))
}

export async function lookupResourceMetadata(url: string) {
  const response = await db().functions.invoke<{ title: string; source: string }>('resource-metadata', { body: { url } })
  if (response.error && 'context' in response.error && response.error.context instanceof Response && response.error.context.status === 429) {
    throw new Error('자료 조회 한도에 도달했어요. 잠시 후 다시 시도하거나 직접 입력해 주세요.')
  }
  if (response.error || !response.data) throw new Error('공개 영상 제목을 확인하지 못했어요. 링크를 확인하거나 직접 입력해 주세요.')
  return response.data
}
