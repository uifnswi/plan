import type { AuthRepository, PlannerRepository } from './repository'

const base = import.meta.env.VITE_API_BASE_URL ?? '/api'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(base + path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  if (!response.ok) throw new Error(`${init?.method ?? 'GET'} ${path}: ${response.status}`)
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

async function requestFile(path: string): Promise<Blob> {
  const response = await fetch(base + path, { credentials: 'include' })
  if (!response.ok) throw new Error(`GET ${path}: ${response.status}`)
  return response.blob()
}

const send = <T,>(method: string, path: string, body?: unknown) =>
  request<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
const id = encodeURIComponent
const query = (params: Record<string, string>) => `?${new URLSearchParams(params)}`

/** 경로는 제안이며 아직 서버와 맞춰 보지 않았다. 실제 API가 정해지면 이 파일만 고친다. */
export const httpRepository: PlannerRepository = {
  getToday: () => request('/today'),

  listProjects: () => request('/projects'),
  getCurrentProject: () => request('/projects/current'),
  setCurrentProject: (projectId) => send('PUT', '/projects/current', { projectId }),
  createProject: (input) => send('POST', '/projects', input),
  updateProject: (p, patch) => send('PATCH', `/projects/${id(p)}`, patch),
  deleteProject: (p) => send('DELETE', `/projects/${id(p)}`),
  getDeletionScope: (p, subjectId) => request(`/projects/${id(p)}/deletion-scope${subjectId ? query({ subjectId }) : ''}`),

  listSubjects: (p) => request(`/projects/${id(p)}/subjects`),
  createSubject: (p, input) => send('POST', `/projects/${id(p)}/subjects`, input),
  updateSubject: (s, patch) => send('PATCH', `/subjects/${id(s)}`, patch),
  deleteSubject: (s) => send('DELETE', `/subjects/${id(s)}`),

  listTasks: (p, from, to) => request(`/projects/${id(p)}/tasks${query({ from, to })}`),
  createTask: (input) => send('POST', '/tasks', input),
  updateTask: (t, patch) => send('PATCH', `/tasks/${id(t)}`, patch),
  deleteTask: (t) => send('DELETE', `/tasks/${id(t)}`),
  listKeptRecords: (p) => request(`/projects/${id(p)}/kept-records`),
  createRepeatedTasks: (p, input, dates) => send('POST', `/projects/${id(p)}/repeated-tasks`, { ...input, dates }),
  getRepeatGuards: (p, repeatId) => request(`/projects/${id(p)}/repeated-tasks/${id(repeatId)}/guards`),
  changeRepeatedTasks: (p, targets, change) => send('PATCH', `/projects/${id(p)}/repeated-tasks`, { targets, change }),
  addStudyTime: (t, seconds) => send('POST', `/tasks/${id(t)}/study-time`, { seconds }),
  listFixedEvents: (from, to) => request(`/fixed-events${query({ from, to })}`),
  createFixedEvents: (input, dates) => send('POST', '/fixed-events', { ...input, dates }),
  updateFixedEvent: (e, patch) => send('PATCH', `/fixed-events/${id(e)}`, patch),
  deleteFixedEvent: (e) => send('DELETE', `/fixed-events/${id(e)}`),
  changeRepeatedEvents: (targets, change) => send('PATCH', '/repeated-events', { targets, change }),

  listMaterials: (p) => request(`/projects/${id(p)}/materials`),
  createMaterial: (input) => send('POST', '/materials', input),
  updateMaterial: (m, patch) => send('PATCH', `/materials/${id(m)}`, patch),
  setSectionsDone: (m, sectionIds, done) => send('PATCH', `/materials/${id(m)}/sections`, { sectionIds, done }),
  deleteMaterial: (m) => send('DELETE', `/materials/${id(m)}`),
  setMaterialFile: (m, file, options) =>
    request(`/materials/${id(m)}/file${query({ name: file.name, ...(options?.pages ? { pages: String(options.pages) } : {}) })}`, { method: 'PUT', body: file, headers: { 'Content-Type': file.type } }),
  recordPdfPages: (m, pages) => send('PATCH', `/materials/${id(m.id)}/file`, { pages }),
  getMaterialFile: (m) => requestFile(`/materials/${id(m.id)}/file`),
  listPlaces: (m) => request(`/materials/${id(m)}/places`),
  savePlace: (m, item, place, ageMs) => send('PUT', `/materials/${id(m)}/places/${id(item)}`, { place, ageMs }),
  getStorageUsage: async () => null,
  getExportSource: () => request('/export'),

  listProblems: (p) => request(`/projects/${id(p)}/problems`),
  saveProblem: (p, data, number) => number === undefined ? send('POST', `/projects/${id(p)}/problems`, data) : send('PATCH', `/projects/${id(p)}/problems/${number}`, data),
  deleteProblem: (p, number) => send('DELETE', `/projects/${id(p)}/problems/${number}`),
  listKnownProblems: () => request('/problems/numbers'),
  listAttempts: (p) => request(`/projects/${id(p)}/problem-attempts`),
  getCodingSettings: (p) => request(`/projects/${id(p)}/coding-settings`),
  saveCodingSettings: (p, settings, dailyGoal) => send('PUT', `/projects/${id(p)}/coding-settings`, { ...settings, dailyGoal }),
  findProblems: (queries) => send('POST', '/problems/search', { queries }),
  findProblemLinks: (ids) => send('POST', '/problems/links', { ids }),
  getSolvedAccount: () => request('/solved-account'),
  listExternalSolves: () => request('/solved-account/solves'),
  startSolvedConnect: (redirectUri, autoSync) => send('POST', '/solved-account/connections', { redirectUri, autoSync }),
  finishSolvedConnect: (code, state) => send('PUT', '/solved-account', { code, state }),
  syncSolved: () => send('POST', '/solved-account/syncs', {}),
  setSolvedAutoSync: (autoSync) => send('PATCH', '/solved-account', { autoSync }),
  disconnectSolved: () => send('DELETE', '/solved-account'),
  assignProblems: (p, entries) => send('POST', `/projects/${id(p)}/problem-assignments`, { entries }),
  recordProblemResult: (p, number, result, triedOn, loggedSeconds) => send('POST', `/projects/${id(p)}/problems/${number}/attempts`, { result, triedOn, loggedSeconds }),
  removeProblemResult: (p, attemptId) => send('DELETE', `/projects/${id(p)}/problem-attempts/${id(attemptId)}`),

  getReport: (p, { range, from, to }) => request(`/projects/${id(p)}/report${query({ range, from, to })}`),
  getWeeklyFrequency: (p) => request(`/projects/${id(p)}/weekly-frequency`),

  getSettings: () => request('/settings'),
  updateSettings: (patch) => send('PATCH', '/settings', patch),

  getAiConnection: () => request('/ai/connection'),
  listExampleRequests: () => request('/ai/examples'),
  requestProposal: (p, text) => send('POST', `/projects/${id(p)}/proposals`, { request: text }),
  resolveProposal: (x, approved) => send('POST', `/proposals/${id(x)}/resolution`, { approved }),
  listPlanHistory: () => request('/proposals/history'),
  getAiPlanStatus: () => request('/ai/plan-status'),
  createAiPlan: (p, input) => send('POST', `/projects/${id(p)}/ai-plans`, input),
  saveAiPlan: (p, input, entries) => send('POST', `/projects/${id(p)}/ai-plans/approval`, { ...input, entries }),
  listChats: (p) => request(`/projects/${id(p)}/ai-chats`),
  listChatMessages: (c) => request(`/ai-chats/${id(c)}/messages`),
  deleteChat: (c) => send('DELETE', `/ai-chats/${id(c)}`),
  sendChat: (p, input) => send('POST', `/projects/${id(p)}/ai-chats/messages`, input),
  applyPlanChange: (m, today) => send('POST', `/ai-changes/${id(m)}/approval`, { today }),
  dismissPlanChange: (m) => send('DELETE', `/ai-changes/${id(m)}`),
  recalculatePlanChange: (m, weight) => send('POST', `/ai-changes/${id(m)}/recalculation`, weight ?? {}),
  undoPlanChange: (h) => send('POST', `/proposals/history/${id(h)}/undo`),
}

export const httpAuthRepository: AuthRepository = {
  getAccount: () => request('/auth/account'),
  // OAuth는 화면 이동으로 시작한다.
  signInWithGoogle: async () => window.location.assign(`${base}/auth/google`),
  signOut: () => send('POST', '/auth/sign-out'),
}
