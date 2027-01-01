import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/Button'
import { DatePicker } from '@/components/DatePicker'
import { FilterTabs } from '@/components/FilterTabs'
import { useActiveProject, useToday } from '@/data/hooks'
import { periodOf, shiftPeriod } from '@/data/report'
import type { ReportPeriod, ReportRange } from '@/data/types'

const ranges: { value: ReportRange; label: string }[] = [
  { value: 'day', label: '일간' }, { value: 'week', label: '주간' }, { value: 'month', label: '월간' }, { value: 'custom', label: '직접 선택' },
]
const units = { day: '날', week: '주', month: '달', custom: '기간' }
const nows = { day: '오늘', week: '이번 주', month: '이번 달' }

/** 리포트에서 볼 기간. 오늘보다 뒤에 시작하는 기간으로는 넘어가지 않는다. */
export function PeriodPicker({ period, onChange }: { period: ReportPeriod; onChange: (period: ReportPeriod) => void }) {
  const today = useToday()
  const project = useActiveProject()
  const { range, from, to } = period
  const until = to < today ? to : today
  const next = shiftPeriod(period, 1)
  const pick = (value: ReportRange) => onChange(value === 'custom' ? { range: value, from, to: until } : periodOf(value, until))
  return (
    <div className="flex min-w-0 flex-col gap-3 lg:shrink-0 lg:items-end">
      <FilterTabs label="기간" options={ranges} value={range} onChange={pick} />
      {range === 'custom' && (
        <div className="grid w-full gap-2 sm:grid-cols-2 md:w-[30rem]">
          <div className="min-w-0"><p className="mb-1 text-caption text-muted">시작하는 날</p><DatePicker label="시작하는 날" required value={from} max={to} period={project} onChange={(v) => onChange({ range, from: v, to })} /></div>
          <div className="min-w-0"><p className="mb-1 text-caption text-muted">끝나는 날</p><DatePicker label="끝나는 날" required value={to} min={from} max={today} period={project} onChange={(v) => onChange({ range, from, to: v })} /></div>
        </div>
      )}
      <div className="flex items-center gap-2">
        <Button variant="outline" size="icon" aria-label={`이전 ${units[range]}`} onClick={() => onChange(shiftPeriod(period, -1))}><ChevronLeft size={20} /></Button>
        <Button variant="outline" size="icon" aria-label={`다음 ${units[range]}`} disabled={range === 'custom' ? next.to > today : next.from > today} onClick={() => onChange(next)}><ChevronRight size={20} /></Button>
        {range !== 'custom' && to < today && <Button variant="quiet" onClick={() => onChange(periodOf(range, today))}>{nows[range]} 보기</Button>}
      </div>
    </div>
  )
}
