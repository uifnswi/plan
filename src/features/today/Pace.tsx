import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'
import { routes } from '@/app/routes'
import { SubjectShape } from '@/components/SubjectShape'
import type { Project, Subject } from '@/data/types'
import { colorVar } from '@/lib/colors'
import { dDay, paceOf, shortDate } from '@/lib/date'

const percent = (ratio: number) => `${ratio * 100}%`

/** 가로축은 날짜다. 막대가 오늘 선에 못 미치면 그만큼 밀린 것이다. 오른쪽에 시험 이름표 자리를 늘 비워 두어 어떤 시험일도 화면을 넘지 않는다. */
export function Pace({ project, subjects, today }: { project: Project; subjects: Subject[]; today: string }) {
  const { startDate, endDate } = project
  const { span, elapsed } = paceOf({ startDate, endDate, today, examDate: null, progress: 0 })
  // 프로젝트와 다른 해의 시험은 연도까지 쓴다.
  const examDay = (date: string) => `${date.slice(0, 4) === endDate.slice(0, 4) || date.slice(0, 4) === startDate.slice(0, 4) ? '' : `${date.slice(0, 4)}년 `}${shortDate(date)}`
  return (
    <section aria-labelledby="pace">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
        <h2 id="pace" className="text-heading font-semibold">{span}일 중 {elapsed}일째</h2>
        <p className="text-muted">막대가 오늘 선까지 오면 계획대로 가고 있는 거예요.</p>
      </div>
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 lg:grid-cols-[13rem_minmax(0,1fr)_9rem] lg:gap-x-8">
        <div className="col-span-2 mb-2 flex justify-between pr-33 text-caption text-muted lg:col-span-1 lg:col-start-2">
          <span>{shortDate(startDate)}</span><span>{shortDate(endDate)}</span>
        </div>
        {subjects.map((s) => {
          const { now, end, done, gap, exam } = paceOf({ startDate, endDate, today, examDate: s.examDate, progress: s.progress })
          const pace = gap === 0 ? '계획대로' : gap > 0 ? `${gap}일 앞섬` : `${-gap}일 밀림`
          const examText = s.examDate ? `, ${examDay(s.examDate)} 시험 ${dDay(today, s.examDate)}` : ''
          return (
            <div key={s.id} className="col-span-full grid grid-cols-subgrid items-center border-t border-line py-4 lg:py-0">
              <div className="flex min-w-0 items-center gap-3 lg:py-5">
                <SubjectShape shape={s.shape} color={s.color} fill={1} size={30} className="shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold">{s.name}</p>
                  <p className="text-caption text-muted">{s.goal}</p>
                </div>
              </div>
              <div className="order-3 col-span-2 mt-3 h-12 pr-33 lg:order-none lg:col-span-1 lg:mt-0 lg:h-full lg:min-h-12" role="img" aria-label={`${s.name} 진도 ${Math.round(s.progress * 100)}%${examText}`}>
                <div className="relative h-full">
                  <span className="absolute top-1/2 left-0 h-px bg-ink/40" style={{ width: percent(end) }} />
                  <span className="absolute top-1/2 left-0 h-4 -translate-y-1/2 rounded-r-full border border-ink" style={{ width: percent(done), background: colorVar(s.color) }} />
                  <span className="absolute inset-y-0 w-0.5 -translate-x-full bg-ink" style={{ left: percent(now) }} />
                  {s.examDate && exam !== 'before' && (
                    <span className="absolute top-1/2 flex w-33 -translate-y-1/2 items-center gap-2 bg-paper py-0.5" style={{ left: percent(end) }}>
                      {exam === 'after' ? <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" className="-mr-1.5 -ml-1 shrink-0" /> : <span className="h-9 w-0.5 shrink-0 bg-ink" />}
                      <span className="min-w-0 leading-tight">
                        <strong className="block text-item leading-tight">{dDay(today, s.examDate)}</strong>
                        <span className="block text-caption leading-tight whitespace-nowrap text-muted">{examDay(s.examDate)}</span>
                      </span>
                    </span>
                  )}
                </div>
              </div>
              <div className="max-w-26 text-right md:max-w-none">
                <p className="font-medium">{pace}</p>
                {exam === 'before' && <p className="text-caption text-muted">{examDay(s.examDate!)} 시험 끝남</p>}
                {exam === 'none' && <Link to={routes.goals.path} aria-label={`${s.name} 시험일 정하기`} className="inline-block py-1 text-caption text-muted underline underline-offset-4 hover:text-ink">시험일 정하기</Link>}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
