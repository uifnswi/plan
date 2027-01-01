import { createContext, use, useEffect, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAddStudyTime, useSetTaskDone, useTimerTasks, useTodayTasks } from '@/data/hooks'
import { controlTimer, getRunningTimer } from '@/data/supabaseRepository'
import type { StudyTask } from '@/data/types'
import { notify } from '@/lib/notify'
import { ReplanOnVisit } from '@/features/manager/ReplanOnVisit'

interface Timer {
  /** 지금 공부할 일정. 오늘 일정이 없으면 null */
  task: StudyTask | null
  startedAt: number | null
  hasRunningSession: boolean
  isBreak?: boolean
  startBreak?: () => void
  select: (taskId: string) => void
  start: (taskId?: string) => void
  pause: () => void
  /** 완료 여부를 바꾼다. 재던 일정이면 시간을 먼저 저장한다. */
  setDone: (taskId: string, done: boolean) => void
}

const TimerContext = createContext<Timer | null>(null)

export function TimerProvider({ children }: { children: ReactNode }) {
  return import.meta.env.VITE_DATA_SOURCE === 'supabase'
    ? <ServerTimerProvider>{children}</ServerTimerProvider>
    : <LocalTimerProvider>{children}</LocalTimerProvider>
}

function ServerTimerProvider({ children }: { children: ReactNode }) {
  const { tasks, ready } = useTimerTasks()
  const client = useQueryClient()
  const queryKey = ['running-timer']
  const running = useQuery({ queryKey, queryFn: getRunningTimer, refetchInterval: 15_000 })
  const [selectedId, setSelected] = useState<string | null>(null)
  const { mutate: saveDone } = useSetTaskDone()
  const activeId = running.data?.taskId
  const task = tasks.find((entry) => entry.id === (activeId ?? selectedId)) ??
    tasks.find((entry) => !entry.done) ?? tasks.at(-1) ?? null
  const isBreak = activeId === task?.id && Boolean(running.data?.isBreak)
  const startedAt = activeId === task?.id && !isBreak ? running.data?.startedAt ?? null : null

  const command = useMutation({
    scope: { id: 'study-timer' },
    mutationFn: async ({ action, taskId, previous }: { action: 'start' | 'pause' | 'break'; taskId: string; previous?: string }) => {
      if (previous && previous !== taskId) await controlTimer('pause', previous)
      await controlTimer(action, taskId)
    },
    onSettled: async () => {
      await Promise.all([queryKey[0]!, 'tasks', 'report', 'timer-records'].map((key) => client.invalidateQueries({ queryKey: [key] })))
    },
    onError: () => notify('타이머를 변경하지 못했어요. 실행 중인 타이머와 네트워크를 확인해 주세요.'),
  })
  const pause = () => {
    if (activeId && !command.isPending) command.mutate({ action: 'pause', taskId: activeId })
  }
  const select = (id: string) => {
    if (id !== activeId) pause()
    setSelected(id)
  }
  const start = (id = task?.id) => {
    if (!id || command.isPending || running.isPending) return
    setSelected(id)
    command.mutate({ action: 'start', taskId: id, previous: activeId })
  }
  const startBreak = () => {
    if (task && activeId === task.id && !isBreak && !command.isPending) command.mutate({ action: 'break', taskId: task.id })
  }
  const setDone = (id: string, done: boolean) => {
    if (command.isPending) return
    const complete = (runningId?: string) => {
      if (id === runningId) command.mutate({ action: 'pause', taskId: id }, { onSuccess: () => saveDone({ id, done }) })
      else saveDone({ id, done })
    }
    if (running.isPending && navigator.onLine) {
      void client.fetchQuery({ queryKey, queryFn: getRunningTimer }).then(
        (session) => complete(session?.taskId),
        () => notify('실행 중인 타이머를 확인하지 못했어요. 다시 시도해 주세요.'),
      )
    } else complete(activeId)
  }

  return (
    <TimerContext value={{ task, startedAt, hasRunningSession: Boolean(activeId), isBreak, startBreak, select, start, pause, setDone }}>
      {ready && <ReplanOnVisit />}
      {children}
    </TimerContext>
  )
}

function LocalTimerProvider({ children }: { children: ReactNode }) {
  const tasks = useTodayTasks()
  const { mutate: addTime } = useAddStudyTime()
  const { mutate: saveDone } = useSetTaskDone()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [startedAtRaw, setStartedAt] = useState<number | null>(null)

  const task =
    tasks.find((t) => t.id === selectedId) ??
    tasks.find((t) => !t.done && t.studiedSeconds > 0) ??
    tasks.find((t) => !t.done) ??
    tasks.at(-1) ??
    null
  // 재던 일정이 삭제되거나 다른 날로 옮겨지면, 그 시간이 다음 일정에 더해지지 않게 멈춘 것으로 본다.
  const startedAt = task?.id === selectedId ? startedAtRaw : null

  const pause = () => {
    if (startedAt === null || !task) return
    addTime({ id: task.id, seconds: Math.floor((Date.now() - startedAt) / 1000) })
    setSelectedId(task.id)
    setStartedAt(null)
  }
  const select = (id: string) => {
    if (id === task?.id) return
    pause()
    setSelectedId(id)
  }
  const start = (id = task?.id) => {
    if (!id || (startedAt !== null && id === task?.id)) return
    pause()
    setSelectedId(id)
    setStartedAt(Date.now())
  }
  const setDone = (id: string, done: boolean) => {
    if (id === task?.id) pause()
    saveDone({ id, done })
    // 끝낸 일정이 선택돼 있으면 비워서 다음 일정으로 넘어가게 한다.
    if (done && id === task?.id) setSelectedId(null)
  }

  return <TimerContext value={{ task, startedAt, hasRunningSession: startedAt !== null, select, start, pause, setDone }}>{children}</TimerContext>
}

export function useTimer() {
  const timer = use(TimerContext)
  if (!timer) throw new Error('TimerProvider 안에서만 쓸 수 있습니다')
  return timer
}

/** 일정에 쌓인 시간(초). 직접 적은 시간도 더한다. 재는 중이면 매초 갱신된다. */
export function useStudiedSeconds(task: StudyTask | null) {
  const { task: active, startedAt } = useTimer()
  const running = startedAt !== null && task !== null && task.id === active?.id
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [running])
  if (!task) return 0
  return task.studiedSeconds + task.loggedSeconds + (running ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0)
}
