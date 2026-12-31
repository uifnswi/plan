import { Link } from 'react-router'
import { routes } from '@/app/routes'
import { SubjectShape } from '@/components/SubjectShape'
import type { Project, Subject } from '@/data/types'
import { colorVar } from '@/lib/colors'
import { dDay, daysBetween, shortDate } from '@/lib/date'

/** 가로축은 날짜다. 막대가 오늘 선에 못 미치면 그만큼 밀린 것이다. */
export function Pace({ project, subjects, today }: { project: Project; subjects: Subject[]; today: string }) {
  const span = daysBetween(project.startDate, project.endDate) + 1
  const elapsed = Math.min(Math.max(daysBetween(project.startDate, today) + 1, 0), span)
  const nowAt = `${(elapsed / span) * 100}%`
  return (
    <section aria-labelledby="pace">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
        <h2 id="pace" className="text-heading font-semibold">{span}일 중 {elapsed}일째</h2>
        <p className="text-muted">막대가 오늘 선까지 오면 계획대로 가고 있는 거예요.</p>
      </div>
      <div className="mt-8 grid grid-cols-[1fr_auto] gap-x-4 md:grid-cols-[13rem_1fr_9rem] md:gap-x-8">
        <div className="col-span-2 mb-2 flex justify-between text-caption text-muted md:col-span-1 md:col-start-2">
          <span>{shortDate(project.startDate)}</span><span>{shortDate(project.endDate)}</span>
        </div>
        {subjects.map((s) => {
          const length = s.examDate ? daysBetween(project.startDate, s.examDate) + 1 : span
          const gap = Math.round(s.progress * length - elapsed)
          return (
            <div key={s.id} className="col-span-full grid grid-cols-subgrid items-center border-t border-line py-4 md:py-0">
              <div className="flex items-center gap-3 md:py-5">
                <SubjectShape shape={s.shape} color={s.color} fill={1} size={30} />
                <div>
                  <p className="font-semibold">{s.name}</p>
                  <p className="text-caption text-muted">{s.goal}</p>
                </div>
              </div>
              <div className="relative order-3 col-span-2 mt-3 h-6 md:order-none md:col-span-1 md:mt-0 md:h-full" role="img" aria-label={`${s.name} 진도 ${Math.round(s.progress * 100)}%`}>
                <span className="absolute top-1/2 left-0 h-px bg-ink/40" style={{ width: `${(length / span) * 100}%` }} />
                <span className="absolute top-1/2 left-0 h-4 -translate-y-1/2 rounded-r-full border border-ink" style={{ width: `${((s.progress * length) / span) * 100}%`, background: colorVar(s.color) }} />
                <span className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: nowAt }} />
                {s.examDate && (
                  <span className="absolute top-1/2 flex -translate-y-1/2 items-center gap-2 bg-paper pr-2 whitespace-nowrap" style={{ left: `${(length / span) * 100}%` }}>
                    <span className="h-5 w-0.5 bg-ink" />
                    <strong className="text-item">{dDay(today, s.examDate)}</strong>
                    <span className="hidden text-caption text-muted lg:inline">{shortDate(s.examDate)} 시험</span>
                  </span>
                )}
              </div>
              <div className="text-right">
                <p className="font-medium">{gap === 0 ? '계획대로' : gap > 0 ? `${gap}일 앞섬` : `${-gap}일 밀림`}</p>
                {!s.examDate && <Link to={routes.goals.path} aria-label={`${s.name} 시험일 정하기`} className="inline-block py-1 text-caption text-muted underline underline-offset-4 hover:text-ink">시험일 정하기</Link>}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
