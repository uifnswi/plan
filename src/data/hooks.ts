import { useEffect, useState } from 'react'
import { queryOptions, useIsMutating, useMutation, useQueries, useQuery, useQueryClient, useSuspenseQueries, useSuspenseQuery } from '@tanstack/react-query'
import { addDays, koreaToday } from '@/lib/date'
import { notify } from '@/lib/notify'
import { authRepository, repository } from '.'
import { queueCompletion } from './offline'
import { createPlaces, mergePlaces, syncPlaces, type LocalPlaces, type Places } from './places'
import { markSections } from './progress'
import type { EventChange, EventTarget, TaskChange, TaskTarget } from './repeats'
import type { UploadOptions } from './repository'
import { currentProject, listOtherDayTasks } from './supabaseRepository'
import type {
  AiPlanReason, AiPlanRequest, AiPlanStatus, CodingSettings, FixedEvent, Material, NewFixedEvent, NewMaterial, NewProject, NewSubject, NewTask, ProblemAssignment, ProblemQuery, ProblemResult, Project, ReportPeriod, Settings, SolvedSync, StudyTask, Subject,
} from './types'

const read = <T,>(queryKey: readonly unknown[], queryFn: () => Promise<T>) => queryOptions({ queryKey, queryFn })

export const useToday = () => useSuspenseQuery({ ...read(['today'], () => repository.getToday()), networkMode: 'always' }).data
const projectsQuery = read(['projects'], () => repository.listProjects())
const isSupabase = import.meta.env.VITE_DATA_SOURCE === 'supabase'
export const useProjects = () => useSuspenseQuery(projectsQuery).data
function useCurrentProjectQuery() {
  const client = useQueryClient()
  return read(['project', 'current'], () => isSupabase
    ? currentProject(client.fetchQuery(projectsQuery))
    : repository.getCurrentProject())
}
export function useSupabaseProjectBootstrap() {
  const current = useCurrentProjectQuery()
  const [projects, selection] = useQueries({ queries: [projectsQuery, current] })
  if (projects.error && !projects.data) throw projects.error
  if (selection.error && selection.data === undefined) throw selection.error
  return selection.data === undefined ? undefined : projects.data
}
export function useActiveProject() {
  const project = useSuspenseQuery(useCurrentProjectQuery()).data
  if (!project) throw new Error('첫 프로젝트를 만들어 주세요.')
  return project
}
export const useSettings = () => useSuspenseQuery(read(['settings'], () => repository.getSettings())).data
const accountQuery = { ...read(['account'], () => authRepository.getAccount()), networkMode: 'always' as const }
export const useAccount = () => useSuspenseQuery(accountQuery).data
export const useAccountState = () => useQuery(accountQuery)
export const useAiConnection = () => useSuspenseQuery(read(['ai-connection'], () => repository.getAiConnection())).data
export const useExampleRequests = () => useSuspenseQuery(read(['ai-examples'], () => repository.listExampleRequests())).data
export const usePlanHistory = () => useSuspenseQuery(read(['plan-history'], () => repository.listPlanHistory())).data

/** subjects는 지금 공부하는 과목, archived는 보관한 과목이다. byId는 둘 다 찾는다. */
const subjectsQuery = (id: string) => read(['subjects', id], () => repository.listSubjects(id))
export function useSubjects() {
  const project = useActiveProject()
  const { data } = useSuspenseQuery(subjectsQuery(project.id))
  const byId = (id: string): Subject => {
    const subject = data.find((s) => s.id === id)
    if (!subject) throw new Error(`과목을 찾을 수 없음: ${id}`)
    return subject
  }
  return { subjects: data.filter((s) => !s.archivedAt), archived: data.filter((s) => s.archivedAt), byId }
}

const tasksQuery = (id: string, from: string, to: string) =>
  read(['tasks', id, from, to], () => repository.listTasks(id, from, to))

const activeTasks = (project: Project, tasks: StudyTask[], subjects: Subject[]) => {
  const archived = new Set(subjects.filter((s) => s.archivedAt).map((s) => s.id))
  return project.status === 'completed' ? [] : tasks.filter((task) => !archived.has(task.subjectId))
}

interface TaskOptions {
  /** 보관한 과목과 프로젝트의 일정도 넣는다. 기록을 보거나 공부 시간을 셀 때만 쓴다. */
  archived?: boolean
}
function useTasks(from: string, to: string, { archived: all = false }: TaskOptions = {}) {
  const project = useActiveProject()
  const [subjects, tasks] = useSuspenseQueries({ queries: [subjectsQuery(project.id), tasksQuery(project.id, from, to)] })
  return all ? tasks.data : activeTasks(project, tasks.data, subjects.data)
}
/** 프로젝트의 모든 일정. 캘린더에서 앞뒤 달까지 보이므로 기간보다 넉넉하게 읽는다. */
export function useProjectTasks(options?: TaskOptions) {
  const project = useActiveProject()
  return useTasks(addDays(project.startDate, -45), addDays(project.endDate, 45), options)
}
export function useTodayTasks(options?: TaskOptions) {
  const today = useToday()
  return useTasks(today, today, options)
}
export function useTimerTasks() {
  const project = useActiveProject()
  const today = useToday()
  const tasks = useQuery(tasksQuery(project.id, today, today))
  const subjects = useQuery(subjectsQuery(project.id))
  return {
    tasks: tasks.data && subjects.data ? activeTasks(project, tasks.data, subjects.data) : [],
    ready: tasks.isSuccess && subjects.isSuccess,
  }
}

export function useOtherDayTasks() {
  const project = useActiveProject()
  const today = useToday()
  const client = useQueryClient()
  const from = addDays(project.startDate, -45)
  const to = addDays(project.endDate, 45)
  const relevant = (tasks: StudyTask[]) => tasks.filter((t) => t.date !== today && (!t.done || t.doneOn === today))
  return useQuery({
    ...read(['tasks', project.id, 'other-days', from, to, today], async () => relevant(
      isSupabase ? await listOtherDayTasks(project.id, from, to, today) : await repository.listTasks(project.id, from, to),
    )),
    initialData: () => {
      if (navigator.onLine) return undefined
      const cached = client.getQueryData<StudyTask[]>(tasksQuery(project.id, from, to).queryKey)
      return cached && relevant(cached)
    },
    initialDataUpdatedAt: 0,
  })
}
/** 지운 일정에 남은 공부 기록. 첫 화면을 막지 않는다. */
export function useKeptRecords() {
  const project = useActiveProject()
  return useQuery(read(['kept-records', project.id], () => repository.listKeptRecords(project.id)))
}
export const useFixedEvents = (from: string, to: string) =>
  useSuspenseQuery(read(['fixed-events', from, to], () => repository.listFixedEvents(from, to))).data

/** 보관한 과목의 자료도 들어 있다. */
export function useMaterials() {
  const project = useActiveProject()
  return useSuspenseQuery(read(['materials', project.id], () => repository.listMaterials(project.id))).data
}
export function useTaskMaterials(wanted: boolean) {
  const project = useActiveProject()
  return useQuery({
    ...read(['materials', project.id], () => repository.listMaterials(project.id)),
    enabled: wanted,
  }).data ?? []
}
/** 서버가 느려도 자료를 여는 것을 이보다 오래 막지 않는다. */
const PLACES_TIMEOUT = 5_000

/** 마지막으로 보던 곳. 열 때마다 서버에서 새로 읽고, 읽는 동안에는 null이다. wanted가 아니면 읽지 않는다. */
export function usePlaces(materialId: string, wanted: boolean) {
  const accountId = useAccount()?.id
  const [places, setPlaces] = useState<Places | null>(null)
  useEffect(() => {
    let stopped = false
    let opened: Places | undefined
    const local: LocalPlaces | null = accountId ? { store: localStorage, account: accountId } : null
    const open = async () => {
      let server = null
      if (wanted && navigator.onLine) {
        const reading = (async () => {
          // 이 기기에서 보내지 못한 기록부터 보내야 서버가 순서를 가려 준다.
          if (local) await syncPlaces(local, repository.savePlace).catch(() => {})
          return repository.listPlaces(materialId)
        })()
        const late = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), PLACES_TIMEOUT))
        server = await Promise.race([reading, late]).catch(() => {
          if (!stopped) notify('보던 곳을 서버에서 읽지 못해 이 기기의 기록으로 열었어요.')
          return null
        })
      }
      if (stopped) return
      opened = createPlaces({ materialId, entries: mergePlaces(server, local, materialId), local, send: repository.savePlace })
      setPlaces(opened)
    }
    void open()
    const flush = () => void opened?.flush()
    const leave = () => { if (document.visibilityState === 'hidden') flush() }
    window.addEventListener('online', flush)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', leave)
    return () => {
      stopped = true
      flush()
      window.removeEventListener('online', flush)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', leave)
    }
  }, [materialId, accountId, wanted])
  return places
}
/** 화면을 막지 않는다. 확인하지 못하면 null */
export const useStorageUsage = () => useQuery(read(['storage-usage'], () => repository.getStorageUsage()))

export function useReport(period: ReportPeriod) {
  const project = useActiveProject()
  return useSuspenseQuery(read(['report', project.id, period.range, period.from, period.to], () => repository.getReport(project.id, period))).data
}

/** 이번 주의 최소 학습 빈도. 화면을 막지 않고, 읽는 동안이나 읽지 못하면 빈 목록이다. 공부 기록이 바뀌면 리포트와 함께 새로 읽는다. */
export function useWeeklyFrequency() {
  const project = useActiveProject()
  const today = useToday()
  return useQuery(read(['report', project.id, 'frequency', today], () => repository.getWeeklyFrequency(project.id))).data ?? []
}

/** 백준 문제. 읽는 동안과 오류는 화면이 따로 보여 준다. */
export function useProblems(wanted = true) {
  const project = useActiveProject()
  return useQuery({ ...read(['baekjoon', project.id], () => repository.listProblems(project.id)), enabled: wanted })
}
export function useAttempts(wanted = true) {
  const project = useActiveProject()
  return useQuery({ ...read(['coding-attempts', project.id], () => repository.listAttempts(project.id)), enabled: wanted })
}
/** 학습 설정. 아직 정하지 않았으면 data가 null이다. */
export function useCodingSettings() {
  const project = useActiveProject()
  return useQuery(read(['coding-settings', project.id], () => repository.getCodingSettings(project.id)))
}

/** 모든 프로젝트에서 파일을 올린 자료 */
export function useFileMaterials() {
  const projects = useProjects()
  return useQuery(read(['file-materials', projects.map((p) => p.id)], async () => {
    const lists = await Promise.all(projects.map(async (p) => (await repository.listMaterials(p.id)).map((material) => ({ material, project: p.name }))))
    return lists.flat().filter(({ material }) => material.content?.type === 'file')
  }))
}

/** 저장한 뒤 관련된 화면을 새로 읽는다. */
function useSave<V, R>(save: (v: V) => Promise<R>, stale: string[], failure = '저장하지 못했어요. 다시 시도해 주세요.') {
  const client = useQueryClient()
  return useMutation({
    mutationFn: save,
    networkMode: 'always',
    onSuccess: () => Promise.all(stale.map((key) => client.invalidateQueries({ queryKey: [key] }))),
    onError: () => notify(failure),
  })
}

/** 화면을 먼저 바꾸고, 저장에 실패하면 서버 상태로 되돌린다. */
function useTaskMutation<V extends { id: string }>(
  save: (v: V) => Promise<unknown>,
  optimistic: (task: StudyTask, v: V) => StudyTask | null,
) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: save,
    networkMode: 'always',
    onMutate: (v) => {
      const saved = client.getQueriesData<StudyTask[]>({ queryKey: ['tasks'] })
        .map(([key, tasks]) => ({ key, task: tasks?.find((task) => task.id === v.id) }))
      client.setQueriesData<StudyTask[]>({ queryKey: ['tasks'] }, (list) =>
        list?.flatMap((t) => (t.id === v.id ? (optimistic(t, v) ?? []) : t)),
      )
      return saved
    },
    onSuccess: (_result, v) => {
      // 날짜나 시각이 바뀌면 다른 기간의 목록과 순서도 달라진다.
      if ('patch' in v) void client.invalidateQueries({ queryKey: ['tasks'] })
      else void client.invalidateQueries({ queryKey: ['tasks'], predicate: ({ queryKey }) => queryKey[2] === 'other-days' })
      for (const key of ['report', 'kept-records', 'running-timer', 'baekjoon']) void client.invalidateQueries({ queryKey: [key] })
      void client.invalidateQueries({ queryKey: ['subjects'] })
      void client.invalidateQueries({ queryKey: ['materials'] })
    },
    onError: (_error, v, saved) => {
      for (const { key, task } of saved ?? []) {
        if (!task) continue
        client.setQueryData<StudyTask[]>(key, (entries) => {
          if (!entries) return entries
          return entries.some((entry) => entry.id === v.id) ? entries.map((entry) => entry.id === v.id ? task : entry) : [...entries, task]
        })
      }
      notify('저장하지 못해 원래대로 되돌렸어요. 다시 시도해 주세요.')
      return client.invalidateQueries({ queryKey: ['tasks'] })
    },
  })
}

/** 오늘 끝낸 것으로 표시하거나 완료를 취소한다. 취소하면 직접 적은 시간은 지우고 타이머 시간은 남긴다. */
export function useSetTaskDone() {
  const today = useToday()
  const change = (done: boolean) => ({ done, doneOn: done ? today : null, loggedSeconds: 0 })
  return useTaskMutation(
    async (v: { id: string; done: boolean }) => {
      if (navigator.onLine || import.meta.env.VITE_DATA_SOURCE !== 'supabase') return repository.updateTask(v.id, change(v.done))
      const account = await authRepository.getAccount()
      if (!account?.id || !v.done) throw new Error('오프라인에서는 완료 표시만 저장할 수 있어요.')
      queueCompletion(account.id, { taskId: v.id, date: today })
      notify('완료 기록을 저장했어요. 온라인에서 동기화할게요.')
    },
    (t, v) => ({ ...t, ...change(v.done) }),
  )
}
/** 공부한 날과 시간을 직접 적어 끝낸다. */
export const useLogStudy = () =>
  useTaskMutation(
    ({ id, ...log }: { id: string; doneOn: string; loggedSeconds: number }) => repository.updateTask(id, { done: true, ...log }),
    (t, v) => ({ ...t, done: true, doneOn: v.doneOn, loggedSeconds: v.loggedSeconds }),
  )
export const useAddStudyTime = () =>
  useTaskMutation(
    (v: { id: string; seconds: number }) => repository.addStudyTime(v.id, v.seconds),
    (t, v) => ({ ...t, studiedSeconds: t.studiedSeconds + v.seconds }),
  )
export const useUpdateTask = () =>
  useTaskMutation(
    (v: { id: string; patch: Partial<NewTask> }) => repository.updateTask(v.id, v.patch),
    (t, v) => ({ ...t, ...v.patch }),
  )
export const useDeleteTask = () => useTaskMutation((v: { id: string }) => repository.deleteTask(v.id), () => null)
export const useCreateTask = () => useSave((v: NewTask) => repository.createTask(v), ['tasks', 'report'])

export const useCreateProject = () => useSave((v: NewProject) => repository.createProject(v), ['projects'])
export const useUpdateProject = () =>
  useSave((v: { id: string; patch: Partial<NewProject & Pick<Project, 'status'>> }) => repository.updateProject(v.id, v.patch), ['projects', 'project', 'report', 'replan'])
export const useDeleteProject = () => useSave((id: string) => repository.deleteProject(id), ['projects', 'project', 'storage-usage'], '삭제하지 못했어요. 다시 시도해 주세요.')
/** 영구 삭제로 사라지는 것. 지우기 직전에 읽으므로 저장해 둔 값을 쓰지 않는다. */
export function useDeletionScope(subjectId?: string) {
  const project = useActiveProject()
  return useQuery({ ...read(['deletion-scope', project.id, subjectId], () => repository.getDeletionScope(project.id, subjectId)), staleTime: 0, gcTime: 0 })
}
const archiveStale = ['projects', 'project', 'subjects', 'tasks', 'report', 'running-timer', 'replan']
/** 프로젝트를 보관하거나 다시 활성화한다. 지금 프로젝트를 보관하면 진행 중인 다른 프로젝트로 옮긴다. */
export function useArchiveProject() {
  const projects = useProjects()
  const current = useActiveProject()
  return useSave(async (v: { id: string; archived: boolean }) => {
    await repository.updateProject(v.id, { status: v.archived ? 'completed' : 'active' })
    const next = v.archived && v.id === current.id ? projects.find((p) => p.status === 'active' && p.id !== v.id) : undefined
    // 옮기지 못해도 보관은 끝났다. 화면에 보관한 프로젝트라고 나온다.
    return next ? repository.setCurrentProject(next.id).catch(() => undefined) : undefined
  }, archiveStale)
}
export const useSwitchProject = () => useSave((id: string) => repository.setCurrentProject(id), ['project'])

export function useSaveSubject() {
  const project = useActiveProject()
  return useSave(
    (v: { id?: string; input: NewSubject }) =>
      v.id ? repository.updateSubject(v.id, v.input) : repository.createSubject(project.id, v.input),
    ['subjects', 'report'],
  )
}
export const useArchiveSubject = () =>
  useSave((v: { id: string; archived: boolean }) => repository.updateSubject(v.id, { archivedAt: v.archived ? new Date().toISOString() : null }), archiveStale)
export function useDeleteSubject() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => repository.deleteSubject(id),
    onSuccess: (_result, id) => {
      // 과목이 먼저 사라지면 남은 일정이 없는 과목을 찾게 되므로, 딸린 것부터 지운다.
      client.setQueriesData<StudyTask[]>({ queryKey: ['tasks'] }, (list) => list?.filter((t) => t.subjectId !== id))
      client.setQueriesData<Material[]>({ queryKey: ['materials'] }, (list) => list?.filter((m) => m.subjectId !== id))
      client.removeQueries({ queryKey: ['report'] })
      void client.invalidateQueries({ queryKey: ['storage-usage'] })
      client.setQueriesData<Subject[]>({ queryKey: ['subjects'] }, (list) => list?.filter((s) => s.id !== id))
    },
    onError: () => notify('삭제하지 못했어요. 다시 시도해 주세요.'),
  })
}

/** 자료는 저장했지만 파일은 저장하지 못한 경우 */
export class FileNotSaved extends Error {
  readonly material: Material
  constructor(material: Material, cause: unknown) {
    super(cause instanceof Error ? cause.message : '', { cause })
    this.material = material
  }
}
/** 자료를 저장한다. 고치는 자료는 파일부터 올려서, 실패하면 이전 내용이 그대로 남는다. */
export function useSaveMaterial() {
  const client = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (v: { id?: string; input: NewMaterial; keepContent?: boolean; file?: File; upload?: UploadOptions }) => {
      const { content: _content, ...rest } = v.input
      // 그대로 둔 파일 정보는 보내지 않는다. 다른 기기에서 바꾼 파일을 되돌릴 수 있다.
      if (!v.file) return v.id ? repository.updateMaterial(v.id, v.keepContent ? rest : v.input) : repository.createMaterial(v.input)
      if (v.id) {
        await repository.setMaterialFile(v.id, v.file, v.upload)
        return repository.updateMaterial(v.id, rest)
      }
      const created = await repository.createMaterial({ ...v.input, content: null })
      try { return await repository.setMaterialFile(created.id, v.file, v.upload) }
      catch (error) { throw new FileNotSaved(created, error) }
    },
    onSettled: () => Promise.all(['materials', 'storage-usage'].map((key) => client.invalidateQueries({ queryKey: [key] }))),
  })
}
export const useDeleteMaterial = () =>
  useSave((id: string) => repository.deleteMaterial(id), ['materials', 'tasks', 'storage-usage'], '삭제하지 못했어요. 다시 시도해 주세요.')
export const useUpdateMaterial = () =>
  useSave((v: { id: string; patch: Partial<NewMaterial> }) => repository.updateMaterial(v.id, v.patch), ['materials'])

/** 목차의 완료 표시. 누르는 즉시 보이고, 저장에 실패하면 되돌린다. */
export function useSetSectionsDone() {
  const client = useQueryClient()
  const mutationKey = ['sections-done']
  return useMutation({
    mutationKey, networkMode: 'always',
    // 연달아 표시해도 앞의 저장이 끝난 다음에 저장한다.
    scope: { id: 'sections-done' },
    mutationFn: (v: { id: string; sectionIds: string[]; done: boolean }) => repository.setSectionsDone(v.id, v.sectionIds, v.done),
    onMutate: async (v) => {
      await client.cancelQueries({ queryKey: ['materials'] })
      client.setQueriesData<Material[]>({ queryKey: ['materials'] }, (list) =>
        list?.map((m) => (m.id === v.id ? { ...m, ...markSections(m, v.sectionIds, v.done) } : m)))
    },
    onError: () => notify('완료 표시를 저장하지 못해 되돌렸어요. 다시 시도해 주세요.'),
    onSettled: () => { if (client.isMutating({ mutationKey }) === 1) return client.invalidateQueries({ queryKey: ['materials'] }) },
  })
}

export const useCreateFixedEvents = () =>
  useSave((v: { input: NewFixedEvent; dates: string[] }) => repository.createFixedEvents(v.input, v.dates), ['fixed-events'])
export const useDeleteFixedEvent = () =>
  useSave((id: string) => repository.deleteFixedEvent(id), ['fixed-events'], '삭제하지 못했어요. 다시 시도해 주세요.')
export function useUpdateFixedEvent() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (v: { id: string; patch: Partial<NewFixedEvent> }) => repository.updateFixedEvent(v.id, v.patch),
    onMutate: (v) => {
      client.setQueriesData<FixedEvent[]>({ queryKey: ['fixed-events'] }, (list) => list?.map((e) => (e.id === v.id ? { ...e, ...v.patch } : e)))
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['fixed-events'] }),
    onError: () => {
      notify('저장하지 못해 원래대로 되돌렸어요. 다시 시도해 주세요.')
      return client.invalidateQueries({ queryKey: ['fixed-events'] })
    },
  })
}

/**
 * 반복 일정의 미리보기에 쓸 최신 값. 편집 창에서 범위를 고르거나 반복을 만들 때만 읽고 저장해 두지 않는다.
 * repeatId가 없으면 새로 만드는 반복이라 보호 대상을 묻지 않는다.
 */
export function useRepeatSource(repeatId?: string | null) {
  const project = useActiveProject()
  const today = useToday()
  return useQuery({
    ...read(['repeat-source', project.id, repeatId], async () => {
      const [subjects, tasks, fixedEvents, settings, guards] = await Promise.all([
        repository.listSubjects(project.id), repository.listTasks(project.id, '0001-01-01', '9999-12-31'), repository.listFixedEvents('0001-01-01', '9999-12-31'),
        repository.getSettings(), repeatId ? repository.getRepeatGuards(project.id, repeatId) : { recorded: [], replanned: [] },
      ])
      return { today, project, subjects, tasks, fixedEvents, settings, guards }
    }),
    staleTime: 0, gcTime: 0, refetchOnWindowFocus: false, networkMode: 'always',
  })
}
type ProblemInput = Parameters<typeof repository.saveProblem>[1]
export function useSaveProblem() {
  const project = useActiveProject()
  return useSave((v: { data: ProblemInput; number?: number }) => repository.saveProblem(project.id, v.data, v.number), ['baekjoon'], '문제를 저장하지 못했어요. 이미 등록한 번호인지 확인해 주세요.')
}
export function useDeleteProblem() {
  const project = useActiveProject()
  return useSave((number: number) => repository.deleteProblem(project.id, number), ['baekjoon', 'coding-attempts'], '문제를 삭제하지 못했어요.')
}
export function useSaveCodingSettings() {
  const project = useActiveProject()
  return useSave((v: { settings: Omit<CodingSettings, 'levelSetAt'>; dailyGoal: number }) => repository.saveCodingSettings(project.id, v.settings, v.dailyGoal), ['coding-settings', 'projects', 'project'])
}
/** 추천 직전에 이미 있는 번호를 새로 읽는다. 실패는 부르는 화면이 알린다. */
export const useKnownProblems = () => useMutation({ networkMode: 'always', mutationFn: () => repository.listKnownProblems() })
export const useFindProblems = () => useMutation({ networkMode: 'always', mutationFn: (queries: ProblemQuery[]) => repository.findProblems(queries) })
export function useAssignProblems() {
  const project = useActiveProject()
  return useSave((entries: ProblemAssignment[]) => repository.assignProblems(project.id, entries), ['baekjoon', 'tasks', 'subjects', 'report', 'plan-history'],
    '일정에 넣지 못해 아무것도 바꾸지 않았어요. 그사이 달라진 일정이 있을 수 있으니 다시 추천받아 주세요.')
}
export const useFindLinks = () => useMutation({ networkMode: 'always', mutationFn: (ids: number[]) => repository.findProblemLinks(ids) })

/** 연결한 solved.ac 계정. 연결하지 않았으면 data가 null이다. */
export const useSolvedAccount = () => useQuery(read(['solved-account'], () => repository.getSolvedAccount()))
export const useExternalSolves = () => useQuery(read(['solved-account', 'solves'], () => repository.listExternalSolves()))
/** 연결하면 동의 화면으로 옮겨 간다. 결과는 부르는 화면이 알린다. */
export const useStartSolved = () => useMutation({ networkMode: 'always', mutationFn: (v: { redirectUri: string; autoSync: boolean }) => repository.startSolvedConnect(v.redirectUri, v.autoSync) })
/** solved.ac 기록이 바뀌면 함께 새로 읽을 것 */
const solvedKeys = ['solved-account', 'baekjoon', 'coding-attempts', 'tasks', 'subjects', 'report', 'running-timer', 'timer-records']
const syncKey = ['sync-solved']
/** 오래된 기록까지 이어서 불러온다. 한꺼번에 묻지 않도록 횟수를 정해 두고, 남으면 다음에 이어진다. */
export function useSyncSolved() {
  const client = useQueryClient()
  const sync = useMutation({
    mutationKey: syncKey, networkMode: 'always',
    mutationFn: async (): Promise<SolvedSync> => {
      let completed = 0
      for (let round = 0; ; round++) {
        const now = await repository.syncSolved()
        completed += now.completed ?? 0
        if (now.reason || !now.more || round >= 6) return { ...now, completed }
      }
    },
    onSettled: () => Promise.all(solvedKeys.map((key) => client.invalidateQueries({ queryKey: [key] }))),
  })
  return { ...sync, busy: useIsMutating({ mutationKey: syncKey }) > 0 }
}
export const useSolvedAutoSync = () => useSave((on: boolean) => repository.setSolvedAutoSync(on), ['solved-account'])
export const useDisconnectSolved = () =>
  useSave(() => repository.disconnectSolved(), solvedKeys, '연결을 끊지 못했어요. 아무것도 지우지 않았으니 다시 시도해 주세요.')
export function useRecordProblem() {
  const project = useActiveProject()
  return useSave((v: { number: number; result: ProblemResult; triedOn: string; loggedSeconds: number }) =>
    repository.recordProblemResult(project.id, v.number, v.result, v.triedOn, v.loggedSeconds),
  ['baekjoon', 'coding-attempts', 'tasks', 'subjects', 'report', 'running-timer', 'timer-records'])
}
export function useRemoveAttempt() {
  const project = useActiveProject()
  return useSave((id: string) => repository.removeProblemResult(project.id, id), ['baekjoon', 'coding-attempts'], '기록을 지우지 못했어요. 다시 시도해 주세요.')
}

const repeatFailure = '저장하지 못해 아무것도 바꾸지 않았어요. 그사이 달라진 일정이 있는지 다시 확인해 주세요.'
const taskStale = ['tasks', 'subjects', 'report']
export function useCreateRepeatedTasks() {
  const project = useActiveProject()
  return useSave((v: { input: NewTask; dates: string[] }) => repository.createRepeatedTasks(project.id, v.input, v.dates), [...taskStale, 'plan-history'], repeatFailure)
}
export function useChangeRepeatedTasks() {
  const project = useActiveProject()
  return useSave((v: { targets: TaskTarget[]; change: TaskChange | null }) => repository.changeRepeatedTasks(project.id, v.targets, v.change), taskStale, repeatFailure)
}
export const useChangeRepeatedEvents = () =>
  useSave((v: { targets: EventTarget[]; change: EventChange | null }) => repository.changeRepeatedEvents(v.targets, v.change), ['fixed-events'], repeatFailure)

export function useUpdateSettings() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<Settings>) => repository.updateSettings(patch),
    onMutate: (patch) => { client.setQueryData<Settings>(['settings'], (old) => old && { ...old, ...patch }) },
    onSuccess: () => client.invalidateQueries({ queryKey: ['report'] }),
    onError: () => {
      notify('설정을 저장하지 못했어요. 다시 시도해 주세요.')
      return client.invalidateQueries({ queryKey: ['settings'] })
    },
  })
}

const aiPlanStatus = read(['ai-plan-status'], () => repository.getAiPlanStatus())
/** 화면을 막지 않고 따로 읽는다. */
export const useAiPlanStatus = () => useQuery({ ...aiPlanStatus, retry: false }).data
export function useCreateAiPlan() {
  const project = useActiveProject()
  const client = useQueryClient()
  return useMutation({
    mutationFn: (request: AiPlanRequest) => repository.createAiPlan(project.id, request),
    onSuccess: ({ used }) => { if (used !== undefined) client.setQueryData<AiPlanStatus>(aiPlanStatus.queryKey, { reason: null, used }) },
  })
}
export function useSaveAiPlan() {
  const project = useActiveProject()
  const client = useQueryClient()
  return useMutation({
    mutationFn: (v: { request: AiPlanRequest; entries: NewTask[] }) => repository.saveAiPlan(project.id, v.request, v.entries),
    onSuccess: () => Promise.all(['tasks', 'report', 'subjects', 'plan-history'].map((key) => client.invalidateQueries({ queryKey: [key] }))),
  })
}

/** 대화는 기기에 저장하지 않고 서버에서만 읽는다. 화면을 막지 않는다. */
export function useChats() {
  const project = useActiveProject()
  return useQuery(read(['ai-chats', project.id], () => repository.listChats(project.id)))
}
export const useChatMessages = (chatId: string | null) =>
  useQuery({ ...read(['ai-chat', chatId], () => repository.listChatMessages(chatId!)), enabled: chatId !== null })
export function useSendChat() {
  const project = useActiveProject()
  const client = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: (v: { text: string; chatId: string | null }) => repository.sendChat(project.id, v),
    onSuccess: async ({ used, reason }) => {
      if (used !== undefined) client.setQueryData<AiPlanStatus>(aiPlanStatus.queryKey, { reason: null, used })
      // 새 변경안이 다른 대화의 승인 전 변경안을 닫을 수 있어 모두 다시 읽는다.
      const reread = Promise.all(['ai-chats', 'ai-chat'].map((key) => client.invalidateQueries({ queryKey: [key] })))
      // 기다리기를 멈춘 사이 서버가 저장했을 수 있어 실패해도 읽지만, 안내를 늦추지는 않는다.
      if (!reason) await reread
    },
  })
}
export const useDeleteChat = () => useSave((chatId: string) => repository.deleteChat(chatId), ['ai-chats'], '대화를 지우지 못했어요. 다시 시도해 주세요.')
const planChangeStale = ['tasks', 'report', 'subjects', 'settings', 'project', 'projects', 'baekjoon', 'plan-history', 'ai-chat']
/** 변경안의 승인, 취소, 다시 계산, 되돌리기. 실패해도 일정은 그대로다. */
export function usePlanChange() {
  const client = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (v: { do: 'apply' | 'dismiss' | 'recalculate' | 'undo'; id: string; weight?: { index: number; percent: number } }): Promise<{ reason: AiPlanReason | null }> => {
      if (v.do === 'apply') return repository.applyPlanChange(v.id, koreaToday())
      if (v.do === 'recalculate') return repository.recalculatePlanChange(v.id, v.weight)
      if (v.do === 'undo') return repository.undoPlanChange(v.id)
      await repository.dismissPlanChange(v.id)
      return { reason: null }
    },
    onSuccess: ({ reason }) => { if (!reason) return Promise.all(planChangeStale.map((key) => client.invalidateQueries({ queryKey: [key] }))) },
  })
}

export function useRequestProposal() {
  const project = useActiveProject()
  return useSave((text: string) => repository.requestProposal(project.id, text), [], '수정안을 만들지 못했어요. 다시 시도해 주세요.')
}
export const useResolveProposal = () =>
  useSave((v: { id: string; approved: boolean }) => repository.resolveProposal(v.id, v.approved), ['tasks', 'report', 'plan-history'])
