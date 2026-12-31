import { Check, Pause, Play, X } from 'lucide-react'
import { useNavigate } from 'react-router'
import { routes } from '@/app/routes'
import { Button, ButtonLink } from '@/components/Button'
import { Select } from '@/components/Select'
import { SubjectShape } from '@/components/SubjectShape'
import { useSubjects, useTodayTasks } from '@/data/hooks'
import { useStudiedSeconds, useTimer } from '@/features/timer/TimerProvider'
import { colorVar } from '@/lib/colors'
import { clock, duration } from '@/lib/date'

/** 공부한 만큼 화면 아래에서 과목 색이 차오른다. */
export function FocusPage() {
  const tasks = useTodayTasks()
  const { byId } = useSubjects()
  const { task, startedAt, hasRunningSession, isBreak, startBreak, start, pause, select, setDone } = useTimer()
  const seconds = useStudiedSeconds(task)
  const navigate = useNavigate()
  if (!task) {
    return (
      <main className="grid min-h-dvh place-content-center justify-items-center gap-6 px-5">
        <h1 className="text-heading font-semibold">오늘은 잡힌 공부가 없어요</h1>
        {hasRunningSession && <Button variant="outline" onClick={pause}>공부 타이머 정지</Button>}
        <ButtonLink to={routes.calendar.path}>일정 추가하기</ButtonLink>
      </main>
    )
  }
  const subject = byId(task.subjectId)
  const running = startedAt !== null
  const level = Math.min(seconds / (task.plannedMinutes * 60), 1)
  const remaining = Math.ceil(task.plannedMinutes - seconds / 60)

  return (
    <main className="relative isolate flex min-h-dvh flex-col overflow-hidden px-5 py-5 md:px-10 md:py-8">
      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 -z-10 transition-[height] duration-1000 ease-linear" style={{ height: `${level * 100}%`, background: colorVar(subject.color) }} />
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p aria-hidden="true" className="text-caption">공부할 일정</p>
          <Select
            label="공부할 일정" look="line" value={task.id} onChange={select}
            options={tasks.map((t) => {
              const s = byId(t.subjectId)
              return { value: t.id, label: `${s.name}, ${t.title}`, detail: t.done ? '완료' : undefined, icon: <SubjectShape shape={s.shape} color={s.color} fill={1} done={t.done} size={24} /> }
            })}
          />
        </div>
        <ButtonLink to={routes.today.path} variant="quiet" size="icon" aria-label="집중 모드 닫기"><X size={24} /></ButtonLink>
      </div>

      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <h1 className="sr-only">집중 모드</h1>
        <p role="timer" className={`${seconds >= 3600 ? 'text-[clamp(4.5rem,21vw,20rem)]' : 'text-[clamp(6rem,27vw,25rem)]'} leading-[0.95] font-semibold tracking-[-0.065em]`}>{clock(seconds)}</p>
        <p className="mt-4 text-item">{task.scope}, {remaining > 0 ? `${duration(remaining)} 남음` : `계획한 ${duration(task.plannedMinutes)}을 채웠어요`}</p>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3 pb-6">
        <Button size="lg" onClick={() => (running ? pause() : start())} className="min-w-44">
          {running ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
          {running ? '일시정지' : isBreak ? '휴식 끝내고 공부' : seconds ? '이어서 하기' : '시작'}
        </Button>
        {running && startBreak && <Button variant="outline" onClick={startBreak}>휴식 시작</Button>}
        {!task.done && (
          <Button size="lg" variant="outline" onClick={() => { setDone(task.id, true); navigate(routes.today.path) }}><Check size={20} />공부 끝내기</Button>
        )}
      </div>
    </main>
  )
}
