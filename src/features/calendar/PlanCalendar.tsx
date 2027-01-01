import FullCalendar, { type CalendarController, type EventDisplayInfo, type EventInput } from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/react/daygrid'
import interactionPlugin from '@fullcalendar/react/interaction'
import koLocale from '@fullcalendar/react/locales/ko'
import timeGridPlugin from '@fullcalendar/react/timegrid'
import '@fullcalendar/react/skeleton.css'
import { useMemo } from 'react'
import { SubjectShape } from '@/components/SubjectShape'
import type { FixedEvent, NewFixedEvent, StudyTask, Subject, TaskSlot } from '@/data/types'
import { colorVar } from '@/lib/colors'
import { addMinutes, weekdayName, weekdayOf } from '@/lib/date'

export type CalendarView = 'timeGridDay' | 'timeGridWeek' | 'dayGridMonth'

interface Props {
  controller: CalendarController
  initialView: CalendarView
  initialDate: string
  today: string
  tasks: StudyTask[]
  fixedEvents: FixedEvent[]
  subjectOf: (id: string) => Subject
  isRest: (date: string) => boolean
  compact: boolean
  /** 주간 보기의 칸이 좁아 제목만 보여 줄 때 */
  tight: boolean
  onRange: (view: CalendarView, start: string, endExclusive: string) => void
  onOpenTask: (id: string) => void
  onPickSlot: (slot: TaskSlot, allDay: boolean) => void
  /** false를 돌려주면 끌기 전 자리로 되돌린다. 반복 일정은 범위를 고른 다음에 옮긴다. */
  onMove: (id: string, patch: Partial<TaskSlot>) => boolean
  onOpenFixed: (id: string) => void
  onMoveFixed: (id: string, patch: Partial<NewFixedEvent>) => boolean
}

const plugins = [dayGridPlugin, timeGridPlugin, interactionPlugin]
/** 모든 시각을 UTC로 넣고 UTC로 꺼내, 사용자의 시간대와 상관없이 적힌 시각 그대로 다룬다. */
const dateOf = (d: Date) => d.toISOString().slice(0, 10)
const timeOf = (d: Date) => d.toISOString().slice(11, 16)
/** 자정을 넘겨 끝나면 그날의 마지막 시각으로 자른다. */
const endOf = (start: Date, end: Date) => (dateOf(end) === dateOf(start) ? timeOf(end) : '23:59')
const localTime = () => new Date().toTimeString().slice(0, 5)

export function PlanCalendar(p: Props) {
  const { tasks, fixedEvents, subjectOf, compact, tight, isRest } = p
  const events = useMemo<EventInput[]>(() => [
    ...tasks.map((t) => ({
      id: t.id, title: t.title, start: `${t.date}T${t.startTime}`, end: `${t.date}T${addMinutes(t.startTime, t.plannedMinutes)}`,
      color: colorVar(subjectOf(t.subjectId).color), extendedProps: { task: t },
    })),
    ...fixedEvents.map((e) => ({
      id: e.id, title: e.title, start: `${e.date}T${e.startTime}`, end: `${e.date}T${e.endTime}`, color: 'var(--color-wash)',
    })),
  ], [tasks, fixedEvents, subjectOf])

  // 보통은 7시부터 보여 주고, 더 이른 일정이 있으면 그 시각부터 보여 준다.
  const firstHour = [...tasks, ...fixedEvents].reduce((min, e) => (e.startTime < min ? e.startTime : min), '07:00').slice(0, 2)

  const content = ({ event, view, isShort }: EventDisplayInfo) => {
    const task = event.extendedProps.task as StudyTask | undefined
    const month = view.type === 'dayGridMonth'
    if (month && compact) return <span className="sr-only">{event.title}{task?.done ? ', 완료' : ''}</span>
    const subject = task && subjectOf(task.subjectId)
    // 칸이 좁아 글이 잘려도 가리키면 전체를 볼 수 있고, 누르면 일정이 열린다.
    const full = [event.title, subject?.name, event.start && timeOf(event.start)].filter(Boolean).join(', ')
    if (tight && view.type === 'timeGridWeek') {
      return (
        <div title={full} className={`flex h-full gap-1 overflow-clip p-1 text-[0.6875rem] leading-tight font-medium ${compact ? 'flex-col' : ''}`}>
          {subject && <SubjectShape shape={subject.shape} color={subject.color} fill={0} done={task.done} size={16} stroke={1.25} />}
          <p className="min-w-0">{event.title}{task?.done && <span className="sr-only">, 완료</span>}</p>
        </div>
      )
    }
    const time = event.start ? timeOf(event.start) : ''
    return (
      <div title={full} className={`flex h-full min-w-0 gap-1.5 overflow-clip ${month || isShort ? 'items-center px-1.5 py-0.5' : 'items-start p-1.5'}`}>
        {subject && <SubjectShape shape={subject.shape} color={subject.color} fill={0} done={task.done} size={month || isShort ? 15 : 20} stroke={1.25} />}
        <div className="min-w-0 flex-1 text-caption leading-tight">
          <p className={`overflow-hidden font-medium ${month || isShort ? 'whitespace-nowrap' : ''}`}>{event.title}</p>
          {!month && !isShort && <p className="mt-0.5 overflow-hidden whitespace-nowrap opacity-75">{subject ? `${subject.name}, ${time}` : time}</p>}
          {task?.done && <span className="sr-only">완료</span>}
        </div>
      </div>
    )
  }

  return (
    <FullCalendar
      plugins={plugins}
      controller={p.controller}
      locale={koLocale}
      timeZone="UTC"
      headerToolbar={false}
      initialView={p.initialView}
      initialDate={p.initialDate}
      now={() => `${p.today}T${localTime()}`}
      firstDay={1}
      height="auto"
      events={events}
      eventDisplay="block"
      eventInteractive
      editable
      longPressDelay={350}
      dayMaxEvents={compact ? 6 : 4}
      allDaySlot={false}
      slotMinTime={`${firstHour}:00`}
      slotMaxTime="24:00"
      slotDuration="00:30"
      snapDuration="00:10"
      slotMinHeight={compact ? 32 : 28}
      eventShortHeight={44}
      slotEventOverlap={false}
      nowIndicator
      datesSet={(info) => p.onRange(info.view.type as CalendarView, dateOf(info.start), dateOf(info.end))}
      eventClick={({ event, view }) => {
        // 작은 화면의 월간 보기에서는 막대가 얇아 일정 대신 그날을 연다.
        if (compact && view.type === 'dayGridMonth') { if (event.start) p.onPickSlot({ date: dateOf(event.start), startTime: '09:00', plannedMinutes: 60 }, true) }
        else if (event.extendedProps.task) p.onOpenTask(event.id)
        else p.onOpenFixed(event.id)
      }}
      dateClick={({ date, allDay }) => p.onPickSlot({ date: dateOf(date), startTime: allDay ? '09:00' : timeOf(date), plannedMinutes: 60 }, allDay)}
      eventDrop={({ event, view, revert }) => {
        if (!event.start) return
        // 월간 보기에서는 날짜만 바뀐다.
        const date = dateOf(event.start)
        const dayOnly = view.type === 'dayGridMonth'
        const moved = event.extendedProps.task
          ? p.onMove(event.id, dayOnly ? { date } : { date, startTime: timeOf(event.start) })
          : p.onMoveFixed(event.id, dayOnly || !event.end ? { date } : { date, startTime: timeOf(event.start), endTime: endOf(event.start, event.end) })
        if (!moved) revert()
      }}
      eventResize={({ event, revert }) => {
        if (!event.start || !event.end) return
        const resized = event.extendedProps.task
          ? p.onMove(event.id, { plannedMinutes: Math.round((+event.end - +event.start) / 60000) })
          : p.onMoveFixed(event.id, { endTime: endOf(event.start, event.end) })
        if (!resized) revert()
      }}
      eventContent={content}
      eventClass="cursor-pointer text-ink focus-visible:outline-2"
      blockEventClass={({ event, view }) => {
        const task = event.extendedProps.task as StudyTask | undefined
        const fill = !task || task.done ? 'bg-(--fc-event-color)' : 'bg-[color-mix(in_srgb,var(--fc-event-color)_42%,var(--color-paper))]'
        return `${fill} ${view.type === 'dayGridMonth' ? 'mx-0.5 mb-0.5 rounded-md' : 'rounded-lg ring-2 ring-paper'} ${view.type === 'dayGridMonth' && compact ? 'h-1.5 min-h-1.5' : ''}`
      }}
      columnEventInnerClass="h-full min-h-0 overflow-clip"
      dayLaneInnerClass="mx-0.5"
      dayHeaderDividerClass="border-b border-ink"
      dayHeaderClass="border border-transparent"
      dayHeaderAlign="center"
      dayHeaderContent={({ date, view }) => {
        const iso = dateOf(date)
        const name = weekdayName(weekdayOf(iso))
        if (view.type === 'dayGridMonth') return <span className="block py-2 text-caption text-muted">{name}</span>
        const isToday = iso === p.today
        return (
          <span className="flex flex-col items-center gap-0.5 py-2">
            <span className="text-caption text-muted">{isRest(iso) ? '쉬는 날' : name}</span>
            <span className={`grid h-9 min-w-9 place-items-center rounded-full px-1 text-item font-semibold ${isToday ? 'bg-ink text-paper' : ''}`}>{Number(iso.slice(8))}</span>
          </span>
        )
      }}
      dayHeaders={!(compact && p.controller.view?.type === 'timeGridDay')}
      dayRowClass="border border-line"
      dayCellClass={({ date, isOther }) => `border border-line ${compact ? 'min-h-20' : 'min-h-34'} ${isOther ? 'opacity-40' : ''} ${isRest(dateOf(date)) ? 'rest-day' : ''}`}
      dayCellTopContent={({ date }) => {
        const iso = dateOf(date)
        return (
          <span className="flex items-center gap-1.5 p-1 text-caption">
            <span className={`grid h-7 min-w-7 place-items-center rounded-full font-semibold ${iso === p.today ? 'bg-ink text-paper' : ''}`}>{Number(iso.slice(8))}</span>
            {isRest(iso) && !compact && <span className="text-muted">쉬는 날</span>}
          </span>
        )
      }}
      dayLaneClass={({ date }) => `border border-line ${isRest(dateOf(date)) ? 'rest-day' : ''}`}
      slotLaneClass={({ isMinor }) => `border ${isMinor ? 'border-transparent' : 'border-line'}`}
      slotHeaderClass="justify-end border border-transparent"
      slotHeaderDividerClass="border-e border-transparent"
      slotHeaderInnerClass={({ isFirst }) => `relative -top-2.5 pr-2 text-caption text-muted ${isFirst ? 'invisible' : ''}`}
      slotHeaderFormat={{ hour: 'numeric', hour12: false }}
      nowIndicatorLineClass="-mt-px border border-ink"
      nowIndicatorDotClass="-m-[5px] size-2.5 rounded-full bg-ink"
      moreLinkClass="mx-1 cursor-pointer rounded text-caption text-muted"
      moreLinkContent={({ num }) => `${num}개 더`}
      moreLinkClick="timeGridDay"
    />
  )
}
