import { SubjectShape } from '@/components/SubjectShape'
import { weeklyGoal } from '@/data/frequency'
import type { Report, Subject } from '@/data/types'
import { StudyWeek, frequencyText } from '@/features/goals/StudyWeek'
import { shortDate } from '@/lib/date'

/** 과목마다 공부한 날과 최소 학습 빈도. 일간과 주간은 한 주를, 더 긴 기간은 채운 주를 센다. */
export function Frequency({ report, subjects }: { report: Report; subjects: Subject[] }) {
  const days = report.frequency[0]?.week?.days
  return (
    <section aria-labelledby="frequency" className="mt-20">
      <h2 id="frequency" className="border-b border-ink pb-4 text-heading font-semibold">학습 빈도</h2>
      <ul className="grid gap-x-20 lg:grid-cols-2">
        {subjects.map((s) => {
          const f = report.frequency.find((x) => x.subjectId === s.id)
          if (!f) return null
          const text = f.week ? (f.week.target === null ? `${f.week.count}일 공부` : frequencyText(s, f.week))
            : f.weeks.total ? `목표를 채운 주 ${f.weeks.total}주 중 ${f.weeks.met}주` : `${f.studiedDays}일 공부`
          return (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-line py-4">
              <div className="flex min-w-0 flex-1 basis-48 items-center gap-4">
                {!f.week && <SubjectShape shape={s.shape} color={s.color} fill={1} size={32} />}
                <div className="min-w-0">
                  <h3 className="font-semibold">{s.name}{s.archivedAt && <span className="text-caption font-normal text-muted"> 보관함</span>}</h3>
                  <p>{text}</p>
                  {f.week?.target === null && weeklyGoal(s.minimumFrequency) !== null && !s.archivedAt && <p className="text-caption text-muted">보관한 날이 있는 주라 목표와 비교하지 않아요</p>}
                  {!f.week && f.weeks.total > 0 && <p className="text-caption text-muted">공부한 날 {f.studiedDays}일, 최소 빈도 {s.minimumFrequency}</p>}
                </div>
              </div>
              {f.week && <div className="w-full max-w-72"><StudyWeek subject={s} week={f.week} /></div>}
            </li>
          )
        })}
      </ul>
      <p className="mt-3 text-caption text-muted">
        {report.range === 'day' && days && `${shortDate(days[0]!.date)}부터 ${shortDate(days[6]!.date)}까지 한 주를 세요. `}
        {!days && '기간 안에서 월요일부터 일요일까지 모두 지난 주만 목표와 비교해요. '}
        하루에 여러 번 공부해도 한 번으로 세요.
        {!report.isNow && ' 예전 목표와 쉬는 날은 저장하지 않아 지금 설정과 비교해요.'}
      </p>
    </section>
  )
}
