import { createContext, use, useEffect, useState, type ReactNode } from 'react'
import { useAddStudyTime, useSetTaskDone, useTodayTasks } from '@/data/hooks'
import type { StudyTask } from '@/data/types'

interface Timer {
  /** 지금 공부할 일정. 오늘 일정이 없으면 null */
  task: StudyTask | null
  startedAt: number | null
  select: (taskId: string) => void
  start: (taskId?: string) => void
  pause: () => void
  /** 완료 여부를 바꾼다. 재던 일정이면 시간을 먼저 저장한다. */
  setDone: (taskId: string, done: boolean) => void
}

const TimerContext = createContext<Timer | null>(null)

export function TimerProvider({ children }: { children: ReactNode }) {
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

  return <TimerContext value={{ task, startedAt, select, start, pause, setDone }}>{children}</TimerContext>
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
