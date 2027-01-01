import { Trash2 } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/Button'
import { DeleteButton } from '@/components/DeleteButton'
import { DatePicker } from '@/components/DatePicker'
import { Field, TextInput } from '@/components/Field'
import { Sheet } from '@/components/Sheet'
import { TimePicker } from '@/components/TimePicker'
import { useActiveProject, useCreateFixedEvents, useDeleteFixedEvent, useUpdateFixedEvent } from '@/data/hooks'
import { eventChangeOf, type EventChange } from '@/data/repeats'
import type { FixedEvent, NewFixedEvent, TaskSlot } from '@/data/types'
import { addMinutes, dateRange, shortDate, weekdayName, weekdayOf } from '@/lib/date'
import { notify } from '@/lib/notify'
import { EventScope, NewEventsReview } from './RepeatReview'

/** 저장하기 전에 확인할 반복 일정 */
type Step =
  | { kind: 'add'; input: NewFixedEvent; dates: string[] }
  | { kind: 'change'; change: EventChange; input: NewFixedEvent }
  | { kind: 'delete' }

/** 아르바이트나 약속처럼 공부할 수 없는 시간. */
export function FixedEventEditor({ event, slot, top, onClose }: { event?: FixedEvent; slot?: TaskSlot; top?: ReactNode; onClose: () => void }) {
  const project = useActiveProject()
  const create = useCreateFixedEvents()
  const update = useUpdateFixedEvent()
  const remove = useDeleteFixedEvent()
  const [date, setDate] = useState(event?.date ?? slot?.date ?? '')
  const [start, setStart] = useState(event?.startTime ?? slot?.startTime ?? '09:00')

  const [weekly, setWeekly] = useState(false)
  const [step, setStep] = useState<Step | null>(null)

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const input = { title: String(f.get('title')).trim(), date, startTime: start, endTime: String(f.get('endTime')) }
    if (!event && f.get('weekly')) {
      setStep({ kind: 'add', input, dates: dateRange(date, project.endDate).filter((_, index) => index % 7 === 0) })
      return
    }
    if (event?.repeatId) {
      const change = eventChangeOf(event, input)
      if (change) setStep({ kind: 'change', change, input })
      else onClose()
      return
    }
    if (event) update.mutate({ id: event.id, patch: input })
    else create.mutate({ input, dates: [date] }, { onSuccess: () => notify('고정 일정을 추가했어요') })
    onClose()
  }
  const erase = () => {
    // 목록에서 사라지면 이 창도 닫히므로, 결과는 창과 상관없이 알린다.
    if (event) remove.mutateAsync(event.id).then(() => notify('고정 일정을 삭제했어요'), () => {})
    onClose()
  }
  const deleteNote = event && `${shortDate(event.date)} ${event.title} 일정을 삭제할까요?`
  const back = () => setStep(null)

  return (
    <Sheet title={!step ? event ? '고정 일정 수정' : '일정 추가' : step.kind === 'add' ? '반복 일정 추가' : step.kind === 'change' ? '반복 일정 수정' : '반복 일정 삭제'} onClose={onClose}>
      {step?.kind === 'add' && <NewEventsReview input={step.input} dates={step.dates} onBack={back} onClose={onClose} />}
      {event && step?.kind === 'change' && <EventScope event={event} change={step.change} onBack={back} onClose={onClose} onOne={() => { update.mutate({ id: event.id, patch: step.input }); onClose() }} />}
      {event && step?.kind === 'delete' && <EventScope event={event} change={null} oneNote={deleteNote} onBack={back} onClose={onClose} onOne={erase} />}
      {/* 돌아왔을 때 적던 값이 남도록 지우지 않고 숨긴다. */}
      <div hidden={step !== null}>
      {top}
      <form onSubmit={submit} className="space-y-5">
        <Field label="이름"><TextInput name="title" required defaultValue={event?.title} placeholder="예: 아르바이트" /></Field>
        <Field label="날짜"><DatePicker required period={project} value={date} onChange={setDate} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="시작"><TimePicker required value={start} onChange={setStart} /></Field>
          <Field label="끝"><TimePicker name="endTime" required min={addMinutes(start, 5)} minMessage="시작보다 늦은 시간을 골라 주세요." defaultValue={event?.endTime ?? addMinutes(start, slot?.plannedMinutes ?? 60)} /></Field>
        </div>
        {!event && date && date < project.endDate && (
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" name="weekly" checked={weekly} onChange={(e) => setWeekly(e.target.checked)} className="size-5 accent-ink" />
            <span>{shortDate(project.endDate)}까지 매주 {weekdayName(weekdayOf(date))}요일에 반복</span>
          </label>
        )}
        {event?.repeatId && <p className="text-caption text-muted">반복하는 일정이에요. 저장하거나 삭제할 때 어디까지 바꿀지 골라요.</p>}
        <Button type="submit" size="lg" className="w-full">{event ? '저장하기' : weekly ? '만들 일정 확인하기' : '추가하기'}</Button>
        {event && (event.repeatId
          ? <Button variant="quiet" className="-ml-3 !text-danger" onClick={() => setStep({ kind: 'delete' })}><Trash2 size={18} />일정 삭제</Button>
          : <DeleteButton label="일정 삭제" warning={deleteNote ?? ''} pending={remove.isPending} onDelete={erase} />)}
      </form>
      </div>
    </Sheet>
  )
}
