import { Suspense, useDeferredValue, useState } from 'react'
import { SubjectShape } from '@/components/SubjectShape'
import { useMaterials, useReport, useSubjects, useToday } from '@/data/hooks'
import { progressOf } from '@/data/progress'
import { periodOf } from '@/data/report'
import type { Material, Report, ReportPeriod } from '@/data/types'
import { CodingReport } from '@/features/coding/CodingReport'
import { Frequency } from '@/features/report/Frequency'
import { PeriodPicker } from '@/features/report/PeriodPicker'
import { StudyChart } from '@/features/report/StudyChart'
import { colorVar } from '@/lib/colors'
import { addDays, duration, shortDate, weekdayName, weekdayOf } from '@/lib/date'

/** 지금 기간, 바로 앞 기간, 더 예전 기간을 부르는 말과 비교하는 기간을 부르는 말 */
const words = {
  day: { now: '오늘', last: '어제', past: '이날', before: '어제', previous: '전날' },
  week: { now: '이번 주', last: '지난주', past: '이 주에', before: '지난주 이맘때', previous: '그 전주' },
  month: { now: '이번 달', last: '지난달', past: '이달에', before: '지난달 이맘때', previous: '그 전달' },
  custom: { now: '이 기간에', last: '이 기간에', past: '이 기간에', before: '바로 앞 기간', previous: '바로 앞 기간' },
}
const shelves: { title: string; kinds: Material['kind'][] }[] = [
  { title: '교재와 문제집', kinds: ['textbook', 'workbook', 'custom'] },
  { title: '강의', kinds: ['youtube', 'course'] },
  { title: '코딩테스트', kinds: ['coding'] },
]

/** 1월 11일~1월 17일. 올해가 아니면 연도도 쓴다. */
function dates({ from, to }: ReportPeriod, today: string) {
  const full = (date: string) => `${from.slice(0, 4) === today.slice(0, 4) && to.slice(0, 4) === today.slice(0, 4) ? '' : `${date.slice(0, 4)}년 `}${shortDate(date)}`
  return from === to ? full(from) : `${full(from)}~${full(to)}`
}

export function ReportPage() {
  const today = useToday()
  const [period, setPeriod] = useState(() => periodOf('week', today))
  // 새 기간을 읽는 동안 보던 리포트를 흐리게 남겨 둔다.
  const shown = useDeferredValue(period)
  const report = useReport(shown)
  const loading = shown !== period
  const materials = useMaterials()
  const { byId } = useSubjects()
  const { soFar } = report
  const w = words[report.range]
  const when = report.isNow ? w.now : report.range !== 'custom' && addDays(report.to, 1) === periodOf(report.range, today).from ? w.last : w.past
  const before = report.isNow ? w.before : w.previous
  const diff = soFar.studiedMinutes - report.previousStudiedMinutes
  const rate = soFar.taskCount ? Math.round((soFar.doneCount / soFar.taskCount) * 100) : 0
  // 보관한 과목은 이 기간에 기록이 있을 때만 보여 준다.
  const daysOf = (id: string) => report.frequency.find((f) => f.subjectId === id)?.studiedDays ?? 0
  const bySubject = report.bySubject.filter((x) => !byId(x.subjectId).archivedAt || x.studiedMinutes + x.plannedMinutes + daysOf(x.subjectId) > 0).sort((a, b) => b.studiedMinutes - a.studiedMinutes)
  const most = Math.max(1, ...bySubject.flatMap((s) => [s.studiedMinutes, s.plannedMinutes]))

  return (
    <div className="pt-2 md:pt-6">
      <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-start">
        <div className="min-w-0 max-w-4xl">
          <p role="status" className="text-muted">{dates(period, today)}{loading && (navigator.onLine ? ', 불러오는 중' : ', 오프라인에서는 열어 본 기간만 볼 수 있어요')}</p>
          <h1 className="mt-1 text-title font-semibold">{when} <span className="whitespace-nowrap">{duration(soFar.studiedMinutes)}</span> 공부했어요</h1>
          <p className="mt-4 text-item">
            {report.previousStudiedMinutes === 0 ? '비교할 이전 기록은 아직 없어요.' : diff === 0 ? `${before}와 같아요.` : `${before}보다 ${duration(Math.abs(diff))} ${diff > 0 ? '많아요' : '적어요'}.`}
            {soFar.taskCount > 0 && `${report.isNow ? ' 오늘까지' : ''} ${duration(soFar.plannedMinutes)}을 계획했고, 일정 ${soFar.taskCount}개 중 ${soFar.doneCount}개를 끝냈어요.`}
          </p>
        </div>
        <PeriodPicker period={period} onChange={setPeriod} />
      </div>

      <div aria-busy={loading} className={`transition-opacity duration-200 ${loading ? 'opacity-45' : ''}`}>
      <div className="mt-12"><StudyChart buckets={report.buckets} step={report.step} /></div>

      <div className="mt-20 grid gap-x-20 gap-y-16 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section aria-labelledby="by-subject">
          <h2 id="by-subject" className="border-b border-ink pb-4 text-heading font-semibold">과목별 시간</h2>
          <ul>
            {bySubject.map((x) => {
              const s = byId(x.subjectId)
              return (
                <li key={s.id} className="grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-4 border-b border-line py-4">
                  <SubjectShape shape={s.shape} color={s.color} fill={1} size={32} />
                  <div>
                    <p className="font-semibold">{s.name}{s.archivedAt && <span className="text-caption font-normal text-muted"> 보관함</span>}</p>
                    <div className="relative mt-2 h-3.5">
                      <span className="absolute inset-y-0 left-0 rounded-r-full border border-ink" style={{ width: `${(x.studiedMinutes / most) * 100}%`, background: colorVar(s.color), visibility: x.studiedMinutes ? 'visible' : 'hidden' }} />
                      <span className="absolute -inset-y-1 w-0.5 bg-ink" style={{ left: `calc(${(x.plannedMinutes / most) * 100}% - 2px)` }} />
                    </div>
                  </div>
                  <p className="w-24 text-right"><span className="block font-semibold">{duration(x.studiedMinutes)}</span><span className="text-caption text-muted">계획 {duration(x.plannedMinutes)}</span></p>
                </li>
              )
            })}
          </ul>
          <p className="mt-3 text-caption text-muted">세로선이 {report.isNow && '오늘까지 '}계획한 시간이에요.</p>
        </section>

        <div className="space-y-14">
          <section aria-labelledby="streak">
            <h2 id="streak" className="border-b border-ink pb-4 text-heading font-semibold">{report.streakDays}일 연속 공부</h2>
            <ol className="mt-5 grid grid-cols-7 gap-y-4">
              {report.recentDays.map((d) => {
                const ratio = d.plannedMinutes ? d.studiedMinutes / d.plannedMinutes : 0
                return (
                  <li key={d.date} className="flex flex-col items-center gap-1.5" aria-label={`${shortDate(d.date)}, ${d.rest ? '쉬는 날' : duration(d.studiedMinutes)}`}>
                    {d.rest && !d.studiedMinutes ? <span className="grid size-10 place-items-center"><span className="h-0.5 w-4 bg-ink/40" /></span>
                      : <SubjectShape shape="scallop" color="butter" fill={ratio} done={ratio >= 0.8} size={40} />}
                    <span className="text-caption text-muted">{weekdayName(weekdayOf(d.date))}</span>
                  </li>
                )
              })}
            </ol>
            <p className="mt-4 text-caption text-muted">계획의 80%를 넘긴 날은 웃어요. 쉬는 날은 연속 기록을 끊지 않아요.{!report.isNow && ` ${shortDate(report.until)}까지의 기록이에요.`}</p>
          </section>
          <section aria-labelledby="rate">
            <h2 id="rate" className="border-b border-ink pb-4 text-heading font-semibold">계획 달성률 {rate}%</h2>
            <p className="mt-4 text-muted">{soFar.taskCount ? `${when}${report.isNow && report.range !== 'day' ? ' 오늘까지' : ''} 잡은 일정 ${soFar.taskCount}개 가운데 ${soFar.doneCount}개를 끝냈어요.` : '이 기간에는 잡힌 일정이 없어요.'}</p>
            <Archives archives={report.archives} nameOf={(id) => byId(id).name} />
          </section>
        </div>
      </div>

      <Frequency report={report} subjects={bySubject.map((x) => byId(x.subjectId))} />
      <Suspense fallback={null}><CodingReport report={report} /></Suspense>

      <section aria-labelledby="materials" className="mt-20">
        <h2 id="materials" className="text-heading font-semibold">{report.isNow ? '자료 진도' : '지금 자료 진도'}</h2>
        {!report.isNow && <p className="mt-2 text-muted">지난 날짜의 진도는 저장하지 않아, 지금 진도를 보여 드려요.</p>}
        <div className="mt-6 grid gap-x-14 gap-y-10 lg:grid-cols-3">
          {shelves.map(({ title, kinds }) => {
            const items = materials.filter((m) => kinds.includes(m.kind))
            return items.length > 0 && (
              <div key={title}>
                <h3 className="border-b border-ink pb-3 text-item font-semibold">{title}</h3>
                <ul>
                  {items.map((m) => (
                    <li key={m.id} className="border-b border-line py-4">
                      <div className="flex justify-between gap-3"><p className="font-medium">{m.title}</p><p className="shrink-0">{Math.round((progressOf(m).completed / progressOf(m).total) * 100)}%</p></div>
                      <div className="mt-2 h-2 bg-line"><div className="h-full border-r-2 border-ink" style={{ width: `${(progressOf(m).completed / progressOf(m).total) * 100}%`, background: colorVar(byId(m.subjectId).color) }} /></div>
                      <p className="mt-1.5 text-caption text-muted">{byId(m.subjectId).name}{byId(m.subjectId).archivedAt && '(보관함)'}, {progressOf(m).total}{m.unit} 중 {progressOf(m).completed}{m.unit}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
        </div>
      </section>
      </div>
    </div>
  )
}

/** 달성률에서 뺀 보관 기간 */
function Archives({ archives, nameOf }: { archives: Report['archives']; nameOf: (subjectId: string) => string }) {
  if (!archives.length) return null
  return (
    <div className="mt-5">
      <p>보관한 동안 끝내지 않은 일정은 달성률에서 뺐어요.</p>
      <ul className="mt-1 text-caption text-muted">
        {archives.map((a) => (
          <li key={`${a.subjectId}${a.from}${a.to}`}>
            {a.subjectId ? nameOf(a.subjectId) : '프로젝트 전체'}, {a.to === a.from ? shortDate(a.from) : `${shortDate(a.from)}부터 ${a.to ? `${shortDate(a.to)}까지` : '지금까지'}`}
            {!a.startKnown && '. 그 전에 언제 보관했는지는 기록이 없어요'}
          </li>
        ))}
      </ul>
    </div>
  )
}
