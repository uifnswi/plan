import { useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/Button'
import { DeleteButton } from '@/components/DeleteButton'
import { DatePicker } from '@/components/DatePicker'
import { Field, TextInput } from '@/components/Field'
import { Sheet } from '@/components/Sheet'
import { TimePicker } from '@/components/TimePicker'
import { useActiveProject, useCreateFixedEvent, useDeleteFixedEvent, useUpdateFixedEvent } from '@/data/hooks'
import type { FixedEvent, TaskSlot } from '@/data/types'
import { addMinutes, shortDate, weekdayName, weekdayOf } from '@/lib/date'
import { notify } from '@/lib/notify'

/** 아르바이트나 약속처럼 공부할 수 없는 시간. */
export function FixedEventEditor({ event, slot, top, onClose }: { event?: FixedEvent; slot?: TaskSlot; top?: ReactNode; onClose: () => void }) {
  const project = useActiveProject()
  const create = useCreateFixedEvent()
  const update = useUpdateFixedEvent()
  const remove = useDeleteFixedEvent()
  const [date, setDate] = useState(event?.date ?? slot?.date ?? '')
  const [start, setStart] = useState(event?.startTime ?? slot?.startTime ?? '09:00')

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const input = { title: String(f.get('title')).trim(), date, startTime: start, endTime: String(f.get('endTime')) }
    if (event) update.mutate({ id: event.id, patch: input })
    else create.mutate({ input, repeatUntil: f.get('weekly') ? project.endDate : null }, { onSuccess: () => notify('고정 일정을 추가했어요') })
    onClose()
  }
  const erase = (id: string, scope: 'one' | 'following') =>
    remove.mutate({ id, scope }, { onSuccess: () => { notify('고정 일정을 삭제했어요'); onClose() } })

  return (
    <Sheet title={event ? '고정 일정 수정' : '일정 추가'} onClose={onClose}>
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
            <input type="checkbox" name="weekly" className="size-5 accent-ink" />
            <span>{shortDate(project.endDate)}까지 매주 {weekdayName(weekdayOf(date))}요일에 반복</span>
          </label>
        )}
        {event?.repeatId && <p className="text-caption text-muted">매주 반복하는 일정이에요. 여기서 고치면 이날만 바뀌어요.</p>}
        <Button type="submit" size="lg" className="w-full">{event ? '저장하기' : '추가하기'}</Button>
        {event && (
          <div className="flex flex-col items-start gap-1">
            <DeleteButton label={event.repeatId ? '이날만 삭제' : '일정 삭제'} warning={`${shortDate(event.date)} ${event.title} 일정을 삭제할까요?`} pending={remove.isPending} onDelete={() => erase(event.id, 'one')} />
            {event.repeatId && <DeleteButton label="이후 반복까지 삭제" warning={`${shortDate(event.date)}부터 반복되는 ${event.title} 일정이 모두 사라져요.`} pending={remove.isPending} onDelete={() => erase(event.id, 'following')} />}
          </div>
        )}
      </form>
    </Sheet>
  )
}
