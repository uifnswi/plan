import { Plus } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { Loading } from '@/app/Loading'
import { routes } from '@/app/routes'
import { Button, ButtonLink } from '@/components/Button'
import { useActiveProject, useKeptRecords, useOtherDayTasks, useSubjects, useToday, useTodayTasks } from '@/data/hooks'
import { DayPile } from '@/features/today/DayPile'
import { ManagerEntry } from '@/features/today/ManagerEntry'
import { NowBar } from '@/features/today/NowBar'
import { OtherDays } from '@/features/today/OtherDays'
import { Pace } from '@/features/today/Pace'
import { TaskList } from '@/features/today/TaskList'
import { useStudiedSeconds, useTimer } from '@/features/timer/TimerProvider'
import { dateParts, duration } from '@/lib/date'

const TaskEditor = lazy(() => import('@/features/calendar/TaskEditor').then((m) => ({ default: m.TaskEditor })))

export function TodayPage() {
  const today = useToday()
  const project = useActiveProject()
  const tasks = useTodayTasks()
  // 오늘 공부하고 나서 보관한 과목의 시간도 오늘 공부한 시간이다.
  const allToday = useTodayTasks({ archived: true })
  const otherDays = useOtherDayTasks()
  const finishedToday = [...allToday, ...(otherDays.data ?? [])].filter((t) => t.doneOn === today)
  const { subjects, byId } = useSubjects()
  const { task: active } = useTimer()
  const live = useStudiedSeconds(active)
  const [adding, setAdding] = useState(false)
  const { month, day, weekday } = dateParts(today)
  const planned = tasks.reduce((sum, t) => sum + t.plannedMinutes, 0)
  const timed = allToday.reduce((sum, t) => sum + (t.id === active?.id ? live - t.loggedSeconds : t.studiedSeconds), 0)
  // 오늘 일정을 지워도 오늘 공부한 시간은 줄지 않는다.
  const records = useKeptRecords()
  const kept = (records.data ?? []).reduce((sum, k) => sum + (k.date === today ? k.studiedSeconds : 0) + (k.doneOn === today ? k.loggedSeconds : 0), 0)
  const studied = finishedToday.reduce((sum, t) => sum + t.loggedSeconds, timed + kept) / 60
  const loadingSummary = otherDays.isLoading || records.isLoading
  const canAdd = subjects.length > 0 && project.status === 'active'
  const left = tasks.filter((t) => !t.done).length

  return (
    <div className="space-y-20 pt-2 md:space-y-28 md:pt-6">
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:gap-16">
        <div>
          <h1>
            <span className="block text-heading font-semibold">{month}월 {weekday}</span>
            <span className="sr-only">{day}일</span>
          </h1>
          <div className="flex items-end border-b-2 border-ink">
            <span aria-hidden="true" className="-mb-[0.105em] -ml-[0.04em] text-[43vw] lg:text-[clamp(15rem,25vw,23rem)] leading-[0.92] font-semibold tracking-[-0.075em]">{day}</span>
            <div className="ml-3 min-w-0 flex-1 md:ml-6"><DayPile tasks={tasks} extra={finishedToday.filter((t) => t.date !== today && subjects.some((s) => s.id === t.subjectId))} subjectOf={byId} /></div>
          </div>
          {loadingSummary
            ? <div role="status" aria-label="공부 시간 불러오는 중이에요" className="mt-6 h-9 w-56 max-w-full rounded bg-wash" />
            : <p className="mt-6 text-heading font-semibold tracking-tight">{planned ? `${duration(planned)} 중 ${duration(studied)} 공부했어요` : studied ? `${duration(studied)} 공부했어요` : '쉬거나, 하고 싶은 공부를 넣어 보세요'}</p>}
          <div className="mt-6"><NowBar subjectOf={byId} /></div>
        </div>
        <section aria-labelledby="plan">
          <div className="flex items-center justify-between gap-3 border-b border-ink pb-4">
            <h2 id="plan" className="text-heading font-semibold">{left ? `오늘 할 공부 ${left}개 남음` : tasks.length ? '오늘 공부를 모두 마쳤어요' : '오늘은 잡힌 공부가 없어요'}</h2>
            {canAdd && <Button variant="quiet" size="icon" aria-label="오늘 일정 추가" onClick={() => setAdding(true)} className="-my-1 -mr-2"><Plus size={22} /></Button>}
          </div>
          {subjects.length === 0 && <div className="py-6"><p className="mb-4">과목과 목표를 먼저 정하면 일정을 넣을 수 있어요.</p><ButtonLink to={routes.goals.path}>과목 추가하러 가기</ButtonLink></div>}
          <TaskList tasks={tasks} subjectOf={byId} />
        </section>
      </div>
      {otherDays.isLoading ? <Loading /> : <OtherDays
        tasks={project.status === 'active' ? (otherDays.data ?? []).filter((t) => subjects.some((s) => s.id === t.subjectId)) : []}
        subjectOf={byId}
      />}
      {canAdd && <Pace project={project} subjects={subjects} today={today} />}
      {project.status === 'active' && <ManagerEntry />}
      {adding && <Suspense fallback={<Loading />}><TaskEditor slot={{ date: today, startTime: '19:00', plannedMinutes: 60 }} onClose={() => setAdding(false)} /></Suspense>}
    </div>
  )
}
