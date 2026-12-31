import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useToday } from '@/data/hooks'
import { addDays, addMonths, dateRange, fullDate, weekStart, weekdayName } from '@/lib/date'
import { Button } from './Button'
import { Picker, usePickerValue, type PickerProps } from './Picker'

interface Range { startDate: string; endDate: string }
interface DatePickerProps extends PickerProps {
  required?: boolean
  min?: string
  minMessage?: string
  max?: string
  /** 띠로 표시할 프로젝트 기간 */
  period?: Range
}

/** 날짜 고르기. 값은 `2027-01-21` 형식이고, 비어 있으면 빈 문자열이다. */
export function DatePicker({ name, label, required, min, minMessage, max, period, ...rest }: DatePickerProps) {
  const [value, setValue] = usePickerValue(rest)
  const problem = !value ? (required ? '날짜를 골라 주세요.' : undefined)
    : min && value < min ? minMessage ?? `${fullDate(min)}부터 고를 수 있어요.`
      : max && value > max ? `${fullDate(max)}까지 고를 수 있어요.` : undefined
  return (
    <Picker
      name={name} label={label} value={value} problem={problem} popup="dialog" panelClass="w-[20.5rem] p-3"
      icon={<CalendarDays size={20} />}
      display={value ? <span className="truncate">{fullDate(value)}</span> : <span className="text-muted">날짜 고르기</span>}
    >
      {(close) => <Calendar value={value} min={min} max={max} period={period} clearable={!required} onPick={(v) => { setValue(v); close() }} />}
    </Picker>
  )
}

const months = Array.from({ length: 12 }, (_, i) => i + 1)

function Calendar({ value, min = '', max = '9999', period, clearable, onPick }: { value: string; min?: string; max?: string; period?: Range; clearable: boolean; onPick: (iso: string) => void }) {
  const today = useToday()
  const limit = (iso: string) => (iso < min ? min : iso > max ? max : iso)
  const [cursor, setCursor] = useState(() => limit(value || today))
  const [view, setView] = useState<'days' | 'months'>('days')
  const grid = useRef<HTMLDivElement>(null)
  const moved = useRef(false)
  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
  }, [cursor, view])

  const month = cursor.slice(0, 7)
  const year = Number(cursor.slice(0, 4))
  const first = weekStart(`${month}-01`)
  const step = view === 'days' ? 1 : 12
  const unit = view === 'days' ? '달' : '해'
  const earlier = addMonths(cursor, -step).slice(0, view === 'days' ? 7 : 4)

  const later = addMonths(cursor, step).slice(0, earlier.length)

  const onKey = (e: KeyboardEvent) => {
    const next = {
      ArrowLeft: () => addDays(cursor, -1), ArrowRight: () => addDays(cursor, 1), ArrowUp: () => addDays(cursor, -7), ArrowDown: () => addDays(cursor, 7),
      Home: () => weekStart(cursor), End: () => addDays(weekStart(cursor), 6), PageUp: () => addMonths(cursor, -1), PageDown: () => addMonths(cursor, 1),
    }[e.key]
    if (!next) return
    e.preventDefault()
    moved.current = true
    setCursor(limit(next()))
  }

  return (
    <>
      <div className="mb-2 flex items-center justify-between">
        <button type="button" aria-expanded={view === 'months'} onClick={() => setView(view === 'days' ? 'months' : 'days')} className="flex h-14 items-center gap-1.5 rounded-xl px-2.5 hover:bg-wash">
          <span aria-live="polite" className="flex items-baseline gap-2">
            {view === 'days' && <span className="text-[2.25rem] leading-none font-semibold tracking-[-0.03em]">{Number(month.slice(5))}월</span>}
            <span className={view === 'days' ? 'text-muted' : 'text-[2.25rem] leading-none font-semibold tracking-[-0.03em]'}>{year}년</span>
          </span>
          <ChevronDown size={18} aria-hidden="true" className={`transition-transform ${view === 'months' ? 'rotate-180' : ''}`} />
        </button>
        <div className="flex gap-1.5">
          <Button size="icon" aria-label={`이전 ${unit}`} disabled={earlier < min.slice(0, earlier.length)} onClick={() => setCursor(limit(addMonths(cursor, -step)))}><ChevronLeft size={20} /></Button>
          <Button size="icon" aria-label={`다음 ${unit}`} disabled={later > max.slice(0, later.length)} onClick={() => setCursor(limit(addMonths(cursor, step)))}><ChevronRight size={20} /></Button>
        </div>
      </div>

      {view === 'days' ? (
        <div ref={grid} role="grid" aria-label={`${year}년 ${Number(month.slice(5))}월`} onKeyDown={onKey} className="h-[17rem]">
          <div role="row" className="grid h-8 grid-cols-7 place-items-center text-caption text-muted">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => <span key={d} role="columnheader">{weekdayName(d)}</span>)}
          </div>
          {[0, 1, 2, 3, 4, 5].map((w) => (
            <div key={w} role="row" className="grid h-10 grid-cols-7">
              {dateRange(addDays(first, w * 7), addDays(first, w * 7 + 6)).map((d, i) => (
                <div key={d} role="presentation" className={period && d >= period.startDate && d <= period.endDate
                  ? `bg-wash ${i === 0 || d === period.startDate ? 'rounded-l-full' : ''} ${i === 6 || d === period.endDate ? 'rounded-r-full' : ''}` : ''}>
                <button
                  type="button" role="gridcell" aria-label={fullDate(d)} aria-selected={d === value} aria-current={d === today ? 'date' : undefined}
                  disabled={d < min || d > max} tabIndex={d === cursor ? 0 : -1} data-autofocus={d === cursor || undefined} onClick={() => onPick(d)}
                  className={`mx-auto grid size-10 place-items-center rounded-full outline-offset-[-2.5px] transition-colors disabled:text-ink/30 ${
                    d === value ? 'bg-ink font-semibold text-paper outline-offset-2'
                      : `enabled:hover:bg-line ${d.startsWith(month) ? 'font-medium' : 'text-muted'} ${d === today ? 'border border-ink' : ''}`}`}
                >{Number(d.slice(8))}</button>
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div role="group" aria-label={`${year}년의 달`} className="grid h-[17rem] grid-cols-3 gap-1.5">
          {months.map((m) => {
            const key = `${year}-${String(m).padStart(2, '0')}`
            return (
              <button
                key={m} type="button" aria-pressed={key === month} disabled={key < min.slice(0, 7) || key > max.slice(0, 7)}
                onClick={() => { moved.current = true; setCursor(limit(addMonths(cursor, m - Number(month.slice(5))))); setView('days') }}
                className="rounded-xl font-medium transition-colors enabled:hover:bg-wash disabled:text-ink/30 aria-pressed:bg-ink aria-pressed:text-paper"
              >{m}월</button>
            )
          })}
        </div>
      )}

      <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
        <Button variant="quiet" disabled={today < min || today > max} onClick={() => onPick(today)}>오늘</Button>
        {period && view === 'days' && <span className="flex items-center gap-2 px-2 text-caption text-muted"><span aria-hidden="true" className="h-3.5 w-7 rounded-full border border-line bg-wash" />프로젝트 기간</span>}
        {clearable && value && <Button variant="quiet" onClick={() => onPick('')}>지우기</Button>}
      </div>
    </>
  )
}
