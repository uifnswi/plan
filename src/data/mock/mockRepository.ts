import { addDays, weekdayOf } from '@/lib/date'
import { NotConnectedError, type AuthRepository, type PlannerRepository } from '../repository'
import type { ViewingPlace } from '../places'
import { studiedDays, weekOf } from '../frequency'
import { markSections } from '../progress'
import type { EventChange, TaskChange } from '../repeats'
import type { ArchivePeriod, BaekjoonProblem, CodingSettings, FixedEvent, KeptRecord, Material, PlanHistoryItem, PlanProposal, ProblemAttempt, Project, StudyTask, Subject } from '../types'
import * as seed from './fixtures'
import { ANY_TYPE } from '../coding'
import { catalog } from './problems'
import { examples } from './proposals'
import { buildReport, deletionScope } from '../report'

/** 새로고침하면 처음 상태로 돌아가는 메모리 저장소. */
const db = structuredClone({
  projects: [seed.project, seed.pastProject],
  currentProjectId: seed.project.id,
  subjects: seed.subjects,
  tasks: seed.tasks,
  materials: seed.materials,
  fixedEvents: seed.fixedEvents,
  settings: seed.settings,
})
let kept: KeptRecord[] = []
/** 예시의 오늘. 보관한 시각은 서버처럼 저장소가 정한다. */
const now = () => new Date(`${seed.TODAY}T12:00`).toISOString()
// 예시의 끝난 프로젝트는 언제 보관했는지 정해 두지 않았다.
let archivePeriods: ArchivePeriod[] = [{ id: 'archive-past', projectId: seed.pastProject.id, subjectId: null, startedAt: null, endedAt: null, recordedAt: now() }]
const proposals = new Map<string, PlanProposal>()
const history: PlanHistoryItem[] = []
/** 처음에는 비어 있다. 추천을 해 보면 채워진다. */
let problems: (BaekjoonProblem & { projectId: string })[] = []
let attempts: (ProblemAttempt & { projectId: string; setSolved: boolean })[] = []
const codingSettings = new Map<string, CodingSettings>()
const problemOf = (projectId: string, number: number) => problems.find((p) => p.projectId === projectId && p.number === number)
const blank = { solvedOn: null, solvedSynced: false, solvedId: null, label: null, link: null, level: null, tags: [], kind: null, assignedFor: null, taskId: null }
const problemUrl = (number: number) => `https://www.acmicpc.net/problem/${number}`
const files = new Map<string, File>()
const places = new Map<string, ViewingPlace[]>()
let sequence = 0
const newId = (prefix: string) => `${prefix}-${++sequence}`

const reply = <T,>(value: T) =>
  new Promise<T>((resolve) => { const copy = structuredClone(value); setTimeout(() => resolve(copy), 60) })

function patchIn<T extends { id: string }>(list: T[], id: string, patch: Partial<T>) {
  const found = list.find((x) => x.id === id)
  if (!found) return Promise.reject(new Error(`찾을 수 없음: ${id}`))
  return reply(Object.assign(found, patch))
}
function add<T>(list: T[], item: T) {
  list.push(item)
  return reply(item)
}

/** 반복 묶음의 일정 하나에 바꿀 값을 넣는다. null은 연결을 끊는다는 뜻이다. */
function applyChange(item: { date: string }, { dayShift = 0, ...values }: TaskChange | EventChange) {
  Object.assign(item, Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value ?? undefined])), { date: addDays(item.date, dayShift) })
}

function recordArchive(target: Pick<ArchivePeriod, 'projectId' | 'subjectId'>, was: boolean, is: boolean) {
  const open = archivePeriods.find((p) => p.projectId === target.projectId && p.subjectId === target.subjectId && !p.endedAt)
  if (is && !was) archivePeriods.push({ id: newId('archive'), ...target, startedAt: now(), endedAt: null, recordedAt: now() })
  else if (!is && open) open.endedAt = now()
}

const subjectsOf = (projectId: string) => db.subjects.filter((s) => s.projectId === projectId)
const tasksOf = (projectId: string) => {
  const ids = new Set(subjectsOf(projectId).map((s) => s.id))
  return db.tasks.filter((t) => ids.has(t.subjectId))
}
/** 새 일정을 넣을 수 있는 과목. 보관한 과목과 보관한 프로젝트의 과목은 뺀다. */
const openSubjects = (projectId: string) => subjectsOf(projectId).filter((s) => !s.archivedAt && project(projectId).status === 'active')
const keptOf = (projectId: string) => {
  const ids = new Set(subjectsOf(projectId).map((s) => s.id))
  return kept.filter((k) => ids.has(k.subjectId))
}
const isRest = (date: string) => db.settings.restWeekdays.includes(weekdayOf(date)) || db.settings.restDates.includes(date)
const project = (id: string) => db.projects.find((p) => p.id === id)!

function removeMaterials(match: (m: Material) => boolean) {
  const ids = new Set(db.materials.filter(match).map((m) => m.id))
  db.materials = db.materials.filter((m) => !ids.has(m.id))
  for (const t of db.tasks) if (t.materialId && ids.has(t.materialId)) t.materialId = undefined
  ids.forEach((id) => { files.delete(id); places.delete(id) })
}
function removeSubjects(ids: string[]) {
  db.tasks = db.tasks.filter((t) => !ids.includes(t.subjectId))
  kept = kept.filter((k) => !ids.includes(k.subjectId))
  removeMaterials((m) => ids.includes(m.subjectId))
  db.subjects = db.subjects.filter((s) => !ids.includes(s.id))
  archivePeriods = archivePeriods.filter((p) => !ids.includes(p.subjectId ?? ''))
}

export const mockRepository: PlannerRepository = {
  getToday: () => reply(seed.TODAY),

  listProjects: () => reply(db.projects),
  getCurrentProject: () => reply(project(db.currentProjectId)),
  setCurrentProject: (id) => { db.currentProjectId = id; return reply(project(id)) },
  createProject: (input) => add(db.projects, { ...input, id: newId('project'), status: 'active' }),
  updateProject: (id, patch) => {
    if (patch.status) recordArchive({ projectId: id, subjectId: null }, project(id)?.status === 'completed', patch.status === 'completed')
    return patchIn<Project>(db.projects, id, patch)
  },
  deleteProject: (id) => {
    const rest = db.projects.filter((p) => p.id !== id)
    const next = rest.find((p) => p.status === 'active') ?? rest[0]
    if (!next) return Promise.reject(new Error('마지막 프로젝트는 지울 수 없음'))
    removeSubjects(subjectsOf(id).map((s) => s.id))
    db.projects = rest
    problems = problems.filter((p) => p.projectId !== id)
    attempts = attempts.filter((a) => a.projectId !== id)
    codingSettings.delete(id)
    archivePeriods = archivePeriods.filter((p) => p.projectId !== id)
    if (db.currentProjectId === id) db.currentProjectId = next.id
    return reply(undefined)
  },

  getDeletionScope: (projectId, subjectId) => reply(deletionScope({
    subjects: subjectsOf(projectId), tasks: tasksOf(projectId), kept: keptOf(projectId), problems: problems.filter((p) => p.projectId === projectId).length,
    materials: db.materials.filter((m) => subjectsOf(projectId).some((s) => s.id === m.subjectId)),
  }, subjectId)),

  listSubjects: (projectId) => reply(subjectsOf(projectId)),
  createSubject: (projectId, input) => add(db.subjects, { ...input, id: newId('subject'), projectId, progress: 0, archivedAt: null }),
  updateSubject: (id, patch) => {
    if (patch.archivedAt === undefined) return patchIn<Subject>(db.subjects, id, patch)
    const was = db.subjects.find((s) => s.id === id)?.archivedAt ?? null
    recordArchive({ projectId: null, subjectId: id }, was !== null, patch.archivedAt !== null)
    return patchIn<Subject>(db.subjects, id, { ...patch, archivedAt: patch.archivedAt && (was ?? now()) })
  },
  deleteSubject: (id) => { removeSubjects([id]); return reply(undefined) },

  listTasks: (projectId, from, to) =>
    reply(tasksOf(projectId).filter((t) => t.date >= from && t.date <= to).sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))),
  createTask: (input) => !db.projects.some((p) => openSubjects(p.id).some((s) => s.id === input.subjectId)) ? Promise.reject(new Error('보관한 과목에는 일정을 넣을 수 없음')) : add(db.tasks, { ...input, id: newId('task'), studiedSeconds: 0, done: false, doneOn: null, loggedSeconds: 0 }),
  updateTask: (id, patch) => patchIn<StudyTask>(db.tasks, id, patch),
  deleteTask: (id) => {
    const task = db.tasks.find((t) => t.id === id)
    if (task && task.studiedSeconds + task.loggedSeconds > 0) kept.push({ ...task, sessions: [], deletedAt: new Date().toISOString() })
    db.tasks = db.tasks.filter((t) => t.id !== id)
    for (const p of problems) if (p.taskId === id) p.taskId = null
    return reply(undefined)
  },
  listKeptRecords: (projectId) => reply(keptOf(projectId)),
  createRepeatedTasks: (_projectId, input, dates) => {
    const repeatId = newId('repeat')
    db.tasks.push(...dates.map((date) => ({ ...input, date, repeatId, id: newId('task'), studiedSeconds: 0, done: false, doneOn: null, loggedSeconds: 0 })))
    return reply(undefined)
  },
  // 예시에는 타이머 구간과 자동 재조정이 없다.
  getRepeatGuards: () => reply({ recorded: [], replanned: [] }),
  changeRepeatedTasks: (_projectId, targets, change) => {
    const ids = new Set(targets.map((t) => t.id))
    if (!change) db.tasks = db.tasks.filter((t) => !ids.has(t.id))
    else for (const t of db.tasks) if (ids.has(t.id)) applyChange(t, change)
    return reply(undefined)
  },
  addStudyTime: (id, seconds) =>
    patchIn(db.tasks, id, { studiedSeconds: (db.tasks.find((t) => t.id === id)?.studiedSeconds ?? 0) + seconds }),
  listFixedEvents: (from, to) => reply(db.fixedEvents.filter((e) => e.date >= from && e.date <= to)),
  createFixedEvents: (input, dates) => {
    const repeatId = dates.length > 1 ? newId('repeat') : null
    db.fixedEvents.push(...dates.map((date) => ({ ...input, date, id: newId('fixed'), repeatId })))
    return reply(undefined)
  },
  updateFixedEvent: (id, patch) => patchIn<FixedEvent>(db.fixedEvents, id, patch),
  deleteFixedEvent: (id) => { db.fixedEvents = db.fixedEvents.filter((e) => e.id !== id); return reply(undefined) },
  changeRepeatedEvents: (targets, change) => {
    const ids = new Set(targets.map((t) => t.id))
    if (!change) db.fixedEvents = db.fixedEvents.filter((e) => !ids.has(e.id))
    else for (const e of db.fixedEvents) if (ids.has(e.id)) applyChange(e, change)
    return reply(undefined)
  },

  listMaterials: (projectId) => {
    const ids = new Set(subjectsOf(projectId).map((s) => s.id))
    return reply(db.materials.filter((m) => ids.has(m.subjectId)))
  },
  createMaterial: (input) => add(db.materials, { ...input, id: newId('material') }),
  updateMaterial: (id, patch) => {
    if (patch.content !== undefined && patch.content?.type !== 'file') files.delete(id)
    return patchIn<Material>(db.materials, id, patch)
  },
  setSectionsDone: (id, sectionIds, done) => patchIn<Material>(db.materials, id, markSections(db.materials.find((m) => m.id === id)!, sectionIds, done)),
  deleteMaterial: (id) => { removeMaterials((m) => m.id === id); return reply(undefined) },
  setMaterialFile: (id, file, options) => {
    files.set(id, file)
    return patchIn<Material>(db.materials, id, { content: { type: 'file', name: file.name, mimeType: file.type, pages: options?.pages } })
  },
  recordPdfPages: ({ id }, pages) => {
    const material = db.materials.find((m) => m.id === id)
    if (material?.content?.type === 'file') material.content = { ...material.content, pages }
    return reply(undefined)
  },
  listPlaces: (id) => reply(places.get(id) ?? []),
  savePlace: (id, item, place, ageMs) => {
    const list = places.get(id) ?? []
    const seenAt = new Date(Date.now() - ageMs).toISOString()
    const saved = list.find((p) => p.item === item)
    if (!saved || saved.seenAt <= seenAt) places.set(id, [...list.filter((p) => p !== saved), { item, place, seenAt }])
    return reply(undefined)
  },
  getStorageUsage: async () => null,
  getMaterialFile: ({ id }) => {
    const file = files.get(id)
    return file ? Promise.resolve(file) : Promise.reject(new Error(`파일이 없음: ${id}`))
  },

  listProblems: (projectId) => reply(problems.filter((p) => p.projectId === projectId).sort((a, b) => a.number - b.number)),
  saveProblem: (projectId, data, number) => {
    if (number === undefined) {
      if (problemOf(projectId, data.number!)) return Promise.reject(new Error('이미 등록한 번호'))
      problems.push({ ...blank, projectId, number: data.number!, title: data.title!, difficulty: data.difficulty!, category: data.category!, url: problemUrl(data.number!) })
    } else Object.assign(problemOf(projectId, number)!, data)
    return reply(undefined)
  },
  deleteProblem: (projectId, number) => {
    problems = problems.filter((p) => p.projectId !== projectId || p.number !== number)
    attempts = attempts.filter((a) => a.projectId !== projectId || a.number !== number)
    return reply(undefined)
  },
  listKnownProblems: () => reply(problems.map((p) => p.number)),
  listAttempts: (projectId) => reply(attempts.filter((a) => a.projectId === projectId)),
  getCodingSettings: (projectId) => reply(codingSettings.get(projectId) ?? null),
  saveCodingSettings: (projectId, settings, dailyGoal) => {
    const before = codingSettings.get(projectId)
    codingSettings.set(projectId, { ...settings, levelSetAt: before && before.currentLevel === settings.currentLevel ? before.levelSetAt : new Date().toISOString() })
    project(projectId).dailyProblemMinimum = dailyGoal
    return reply(undefined)
  },
  findProblems: (queries) => reply({
    reason: null,
    pools: queries.map((q) => ({ ...q, stale: false, savedAt: null, problems: q.page > 1 ? [] : catalog.filter((p) => (q.tag === ANY_TYPE || p.tags.includes(q.tag)) && p.level >= q.low && p.level <= q.high) })),
  }),
  // 예시에서는 계정을 연결할 수 없다. 연결된 것처럼 보여 주지 않는다.
  findProblemLinks: () => reply([]),
  getSolvedAccount: () => reply(null),
  listExternalSolves: () => reply([]),
  startSolvedConnect: () => Promise.reject(new NotConnectedError('예시에서는 solved.ac를 연결할 수 없음')),
  finishSolvedConnect: () => Promise.reject(new NotConnectedError('예시에서는 solved.ac를 연결할 수 없음')),
  syncSolved: () => reply({ reason: 'not_connected' }),
  setSolvedAutoSync: () => Promise.reject(new NotConnectedError('예시에서는 solved.ac를 연결할 수 없음')),
  disconnectSolved: () => Promise.reject(new NotConnectedError('예시에서는 solved.ac를 연결할 수 없음')),
  assignProblems: (projectId, entries) => {
    if (entries.some((e) => problems.some((p) => p.number === e.number))) return Promise.reject(new Error('이미 배정한 문제'))
    for (const { subjectId, date, startTime, plannedMinutes, scope, ...problem } of entries) {
      const taskId = newId('task')
      db.tasks.push({ id: taskId, subjectId, date, startTime, plannedMinutes, scope, title: `${problem.label ?? `백준 ${problem.number}번`} ${problem.title}`, studiedSeconds: 0, done: false, doneOn: null, loggedSeconds: 0 })
      problems.push({ ...blank, ...problem, projectId, url: problem.link ?? problemUrl(problem.number), assignedFor: date, taskId })
    }
    return reply(undefined)
  },
  recordProblemResult: (projectId, number, result, triedOn, loggedSeconds) => {
    const problem = problemOf(projectId, number)!
    const setSolved = result !== 'failed' && !problem.solvedOn
    attempts.push({ id: newId('attempt'), projectId, number, result, triedOn, createdAt: new Date().toISOString(), setSolved })
    if (setSolved) problem.solvedOn = triedOn
    const task = db.tasks.find((t) => t.id === problem.taskId)
    if (task && !task.done) Object.assign(task, { done: true, doneOn: triedOn, loggedSeconds })
    return reply(undefined)
  },
  removeProblemResult: (projectId, id) => {
    const removed = attempts.find((a) => a.id === id)!
    attempts = attempts.filter((a) => a !== removed)
    if (removed.setSolved) {
      const next = attempts.filter((a) => a.projectId === projectId && a.number === removed.number && a.result !== 'failed').sort((a, b) => a.triedOn.localeCompare(b.triedOn))[0]
      if (next) next.setSolved = true
      problemOf(projectId, removed.number)!.solvedOn = next?.triedOn ?? null
    }
    return reply(undefined)
  },

  getReport: (projectId, period) => reply(buildReport({
    period, today: seed.TODAY, tasks: tasksOf(projectId), subjects: subjectsOf(projectId), project: project(projectId), isRest, kept: keptOf(projectId), archivePeriods,
  })),

  getWeeklyFrequency: (projectId) => {
    const studied = studiedDays(tasksOf(projectId), [], keptOf(projectId))
    return reply(openSubjects(projectId).map((s) => weekOf(s, studied.get(s.id), seed.TODAY, isRest)))
  },

  getExportSource: () => reply({
    currentProjectId: db.currentProjectId, projects: db.projects, subjects: db.subjects.map(({ progress: _progress, ...s }) => s), tasks: db.tasks,
    fixedEvents: db.fixedEvents, materials: db.materials, problems, attempts: attempts.map(({ setSolved: _setSolved, ...a }) => a),
    codingSettings: [...codingSettings].map(([projectId, s]) => ({ ...s, projectId })), externalSolves: [], sessions: [], kept, archivePeriods, settings: db.settings,
  }),

  getSettings: () => reply(db.settings),
  updateSettings: (patch) => reply(Object.assign(db.settings, patch)),

  getAiConnection: () => reply({ provider: 'chatgpt', status: 'unavailable' }),
  listExampleRequests: () => reply(examples.map((e) => e.request)),
  requestProposal: (projectId, request) => {
    const example = examples.find((e) => e.request === request)
    if (!example) return Promise.reject(new NotConnectedError('AI가 연결되지 않아 자유로운 요청은 처리할 수 없음'))
    const subjects = openSubjects(projectId)
    const open = <T extends { subjectId: string }>(list: T[]) => list.filter((x) => subjects.some((s) => s.id === x.subjectId))
    const built = example.build({ today: seed.TODAY, tasks: open(tasksOf(projectId)), subjects, isRest })
    built.changes = open(built.changes)
    const proposal: PlanProposal = { id: newId('proposal'), request, source: 'example', ...built }
    proposals.set(proposal.id, proposal)
    return reply(proposal)
  },
  resolveProposal: (id, approved) => {
    const proposal = proposals.get(id)
    if (!proposal) return Promise.reject(new Error(`수정안을 찾을 수 없음: ${id}`))
    proposals.delete(id)
    if (approved) {
      for (const c of proposal.changes) {
        const existing = db.tasks.find((t) => t.id === c.taskId)
        if (existing) Object.assign(existing, c.after)
        else db.tasks.push({ id: newId('task'), subjectId: c.subjectId, title: c.title, scope: c.scope, ...c.after, studiedSeconds: 0, done: false, doneOn: null, loggedSeconds: 0 })
      }
    }
    const item: PlanHistoryItem = {
      id, date: seed.TODAY, request: proposal.request, changeCount: proposal.changes.length,
      result: approved ? 'approved' : 'rejected', source: proposal.source,
    }
    history.unshift(item)
    return reply(item)
  },
  listPlanHistory: () => reply(history),

  // 예시 모드에는 AI를 부를 서버가 없다. 답을 지어내지 않는다.
  getAiPlanStatus: () => reply({ reason: 'no_server', used: 0 }),
  createAiPlan: () => reply({ reason: 'no_server' }),
  saveAiPlan: () => reply({ reason: 'no_server' }),
  // 대화도 실제 서버에만 있다.
  listChats: () => reply([]),
  listChatMessages: () => reply([]),
  deleteChat: async () => {},
  sendChat: () => reply({ reason: 'no_server' }),
  applyPlanChange: () => reply({ reason: 'no_server' }),
  dismissPlanChange: async () => {},
  recalculatePlanChange: () => reply({ reason: 'no_server' }),
  undoPlanChange: () => reply({ reason: 'no_server' }),
}

const noServer = () => Promise.reject(new NotConnectedError('로그인 서버가 없음'))
export const mockAuthRepository: AuthRepository = {
  getAccount: () => reply(null),
  signInWithGoogle: noServer,
  signOut: noServer,
}
