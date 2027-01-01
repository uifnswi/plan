import { SubjectShape } from '@/components/SubjectShape'
import type { Subject, WeeklyFrequency } from '@/data/types'
import { shortDate, weekdayName, weekdayOf } from '@/lib/date'

/** 주 5회 중 3회 달성 */
export function frequencyText({ minimumFrequency }: Pick<Subject, 'minimumFrequency'>, { daily, target, count }: WeeklyFrequency) {
  if (target === null) return minimumFrequency || '아직 없음'
  if (target === 0) return '매일, 이번 주는 모두 쉬는 날'
  return daily ? `매일, 주 ${target}회 중 ${count}회 달성` : `주 ${target}회 중 ${count}회 달성`
}

/** 월요일부터 일요일까지 공부한 날만 색을 채운다. 목표를 채운 주에는 웃는다. */
export function StudyWeek({ subject, week }: { subject: Subject; week: WeeklyFrequency }) {
  const met = week.target !== null && week.target > 0 && week.count >= week.target
  return (
    <ol className="grid max-w-80 grid-cols-7">
      {week.days.map((d) => (
        <li key={d.date} className="flex flex-col items-center gap-1" aria-label={`${shortDate(d.date)}, ${d.studied ? '공부함' : d.rest ? '쉬는 날' : '기록 없음'}`}>
          {d.rest && !d.studied ? <span className="grid size-7 place-items-center"><span className="h-0.5 w-3 bg-ink/40" /></span>
            : <SubjectShape shape={subject.shape} color={subject.color} fill={d.studied ? 1 : 0} done={met && d.studied} size={28} />}
          <span className="text-caption text-muted">{weekdayName(weekdayOf(d.date))}</span>
        </li>
      ))}
    </ol>
  )
}
