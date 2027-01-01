import { useState } from 'react'
import { FilterTabs } from '@/components/FilterTabs'
import { SubjectShape } from '@/components/SubjectShape'
import { useMaterials, useReport, useSubjects } from '@/data/hooks'
import { progressOf } from '@/data/progress'
import type { Material, ReportRange } from '@/data/types'
import { StudyChart } from '@/features/report/StudyChart'
import { colorVar } from '@/lib/colors'
import { duration, shortDate, weekdayName, weekdayOf } from '@/lib/date'

const ranges: { value: ReportRange; label: string }[] = [
  { value: 'day', label: '일간' }, { value: 'week', label: '주간' }, { value: 'month', label: '월간' },
]
const words = {
  day: { now: '오늘', before: '어제', unit: '' },
  week: { now: '이번 주', before: '지난주 이맘때', unit: '요일' },
  month: { now: '이번 달', before: '지난달 이맘때', unit: '일' },
}
const shelves: { title: string; kinds: Material['kind'][] }[] = [
  { title: '교재와 문제집', kinds: ['textbook', 'workbook', 'custom'] },
  { title: '강의', kinds: ['youtube', 'course'] },
  { title: '코딩테스트', kinds: ['coding'] },
]

export function ReportPage() {
  const [range, setRange] = useState<ReportRange>('week')
  const report = useReport(range)
  const materials = useMaterials()
  const { byId } = useSubjects()
  const { soFar } = report
  const w = words[range]
  const diff = soFar.studiedMinutes - report.previousStudiedMinutes
  const rate = soFar.taskCount ? Math.round((soFar.doneCount / soFar.taskCount) * 100) : 0
  // 보관한 과목은 이 기간에 기록이 있을 때만 보여 준다.
  const bySubject = report.bySubject.filter((x) => !byId(x.subjectId).archivedAt || x.studiedMinutes + x.plannedMinutes > 0).sort((a, b) => b.studiedMinutes - a.studiedMinutes)
  const most = Math.max(1, ...bySubject.flatMap((s) => [s.studiedMinutes, s.plannedMinutes]))

  return (
    <div className="pt-2 md:pt-6">
      <div className="flex flex-col justify-between gap-6 md:flex-row md:items-start">
        <div className="max-w-4xl">
          <p className="text-muted">{report.from === report.to ? shortDate(report.from) : `${shortDate(report.from)}~${shortDate(report.to)}`}</p>
          <h1 className="mt-1 text-title font-semibold">{w.now} <span className="whitespace-nowrap">{duration(soFar.studiedMinutes)}</span> 공부했어요</h1>
          <p className="mt-4 text-item">
            {report.previousStudiedMinutes === 0 ? '비교할 이전 기록은 아직 없어요.' : diff === 0 ? `${w.before}와 같아요.` : `${w.before}보다 ${duration(Math.abs(diff))} ${diff > 0 ? '많아요' : '적어요'}.`}
            {soFar.taskCount > 0 && ` 오늘까지 ${duration(soFar.plannedMinutes)}을 계획했고, 일정 ${soFar.taskCount}개 중 ${soFar.doneCount}개를 끝냈어요.`}
          </p>
        </div>
        <FilterTabs label="기간" options={ranges} value={range} onChange={setRange} />
      </div>

      <div className="mt-12"><StudyChart buckets={report.buckets} unit={w.unit} /></div>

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
          <p className="mt-3 text-caption text-muted">세로선이 오늘까지 계획한 시간이에요.</p>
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
            <p className="mt-4 text-caption text-muted">계획의 80%를 넘긴 날은 웃어요. 쉬는 날은 연속 기록을 끊지 않아요.</p>
          </section>
          <section aria-labelledby="rate">
            <h2 id="rate" className="border-b border-ink pb-4 text-heading font-semibold">계획 달성률 {rate}%</h2>
            <p className="mt-4 text-muted">{soFar.taskCount ? `${w.now} 오늘까지 잡은 일정 ${soFar.taskCount}개 가운데 ${soFar.doneCount}개를 끝냈어요.` : '이 기간에는 잡힌 일정이 없어요.'}</p>
          </section>
        </div>
      </div>

      <section aria-labelledby="materials" className="mt-20">
        <h2 id="materials" className="text-heading font-semibold">자료 진도</h2>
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
  )
}
