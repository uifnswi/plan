import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { routes } from '@/app/routes'
import { Button } from '@/components/Button'
import { SubjectShape } from '@/components/SubjectShape'
import { useProjectTasks, useSetTaskDone, useToday, useUpdateTask } from '@/data/hooks'
import type { StudyTask, Subject } from '@/data/types'
import { dateParts, duration, shortDate } from '@/lib/date'
import { notify } from '@/lib/notify'
import { StudyLog } from './StudyLog'

const FIRST = 5
type SubjectOf = (id: string) => Subject

/** 지난 일정을 뒤늦게 끝내거나 앞으로 할 일정을 미리 끝낸다. 오늘 끝낸 것은 되돌릴 수 있게 남겨 둔다. */
export function OtherDays({ subjectOf }: { subjectOf: SubjectOf }) {
  const today = useToday()
  const tasks = useProjectTasks()
  const open = (t: StudyTask) => !t.done || t.doneOn === today
  const late = tasks.filter((t) => t.date < today && open(t)).reverse()
  const lateLeft = late.filter((t) => !t.done).length
  const nextDate = tasks.find((t) => t.date > today && !t.done)?.date
  const ahead = tasks.filter((t) => t.date > today && open(t) && (t.done || t.date === nextDate))
  if (!late.length && !ahead.length) return null
  return (
    <section aria-labelledby="other-days">
      <h2 id="other-days" className="text-heading font-semibold">다른 날 공부도 했나요?</h2>
      <p className="mt-2 text-muted">이미 한 공부는 도형을 눌러 기록하고, 지금 할 공부는 오늘로 가져오세요.</p>
      <div className="mt-8 grid gap-x-16 gap-y-12 lg:grid-cols-2">
        {late.length > 0 && <DayList title={lateLeft ? `지난 공부 ${lateLeft}개 남음` : '지난 공부를 모두 마쳤어요'} tasks={late} subjectOf={subjectOf} />}
        {ahead.length > 0 && (
          <DayList title={nextDate ? `미리 하기, ${shortDate(nextDate)} ${dateParts(nextDate).weekday}` : '미리 하기'} tasks={ahead} subjectOf={subjectOf}>
            <p className="mt-4 text-caption text-muted">더 뒤의 일정은 <Link to={routes.calendar.path} className="font-medium text-ink underline underline-offset-4">캘린더</Link>에서 눌러 완료할 수 있어요.</p>
          </DayList>
        )}
      </div>
    </section>
  )
}

function DayList({ title, tasks, subjectOf, children }: { title: string; tasks: StudyTask[]; subjectOf: SubjectOf; children?: ReactNode }) {
  const [all, setAll] = useState(false)
  const [logging, setLogging] = useState<StudyTask | null>(null)
  const { mutate: setDone } = useSetTaskDone()
  const { mutate: update } = useUpdateTask()
  const today = useToday()
  const shown = all ? tasks : tasks.slice(0, FIRST)
  return (
    <div>
      <h3 className="border-b border-ink pb-3 text-item font-semibold">{title}</h3>
      <ul>
        {shown.map((t) => {
          const s = subjectOf(t.subjectId)
          return (
            <li key={t.id} className="grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line py-3 md:gap-x-4">
              <button
                type="button" role="checkbox" aria-checked={t.done} aria-label={`${shortDate(t.date)} ${s.name} ${t.title} 완료`}
                onClick={() => (t.done ? setDone({ id: t.id, done: false }) : setLogging(t))}
                className="grid size-11 place-items-center rounded-full transition-transform hover:scale-110 active:scale-95"
              >
                <SubjectShape shape={s.shape} color={s.color} fill={0} done={t.done} size={36} />
              </button>
              <div className="min-w-0">
                <p className={`font-semibold ${t.done ? 'text-muted' : ''}`}>{t.title}</p>
                <p className="text-caption text-muted">{shortDate(t.date)}, {s.name}, {t.done ? `오늘 ${duration(t.loggedSeconds / 60)} 공부함` : duration(t.plannedMinutes)}</p>
              </div>
              {!t.done && (
                <Button variant="quiet" className="-mr-2 !px-3" aria-label={`${t.title} 오늘 하기`} onClick={() => { update({ id: t.id, patch: { date: today } }); notify('오늘 할 공부로 옮겼어요') }}>오늘 하기</Button>
              )}
            </li>
          )
        })}
      </ul>
      {tasks.length > FIRST && !all && <Button variant="quiet" className="mt-2 -ml-3" onClick={() => setAll(true)}>{tasks.length - FIRST}개 더 보기</Button>}
      {children}
      {logging && <StudyLog task={logging} onClose={() => setLogging(null)} />}
    </div>
  )
}
