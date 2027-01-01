import { useCalendarController } from '@fullcalendar/react'
import { Archive, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { routes } from '@/app/routes'
import { Button } from '@/components/Button'
import { FilterTabs } from '@/components/FilterTabs'
import { Sheet } from '@/components/Sheet'
import { SubjectShape } from '@/components/SubjectShape'
import { useActiveProject, useFixedEvents, useProjectTasks, useSettings, useSubjects, useToday, useUpdateFixedEvent, useUpdateTask } from '@/data/hooks'
import { eventChangeOf, taskChangeOf, type EventChange, type TaskChange } from '@/data/repeats'
import type { FixedEvent, NewFixedEvent, StudyTask, TaskSlot } from '@/data/types'
import { FixedEventEditor } from '@/features/calendar/FixedEventEditor'
import { PlanCalendar, type CalendarView } from '@/features/calendar/PlanCalendar'
import { EventScope, TaskScope } from '@/features/calendar/RepeatReview'
import { TaskEditor } from '@/features/calendar/TaskEditor'
import { addDays, dateParts, dateRange, shortDate, weekStart, weekdayName, weekdayOf } from '@/lib/date'
import { useIsMobile, useMediaQuery } from '@/lib/useMediaQuery'

const views: { value: CalendarView; label: string }[] = [
  { value: 'timeGridDay', label: '일간' },
  { value: 'timeGridWeek', label: '주간' },
  { value: 'dayGridMonth', label: '월간' },
]

function titleOf(view: CalendarView, start: string, end: string) {
  if (view === 'timeGridDay') return `${shortDate(start)} ${dateParts(start).weekday}`
  if (view === 'timeGridWeek') {
    const last = addDays(end, -1)
    return `${shortDate(start)}~${dateParts(last).month === dateParts(start).month ? `${dateParts(last).day}일` : shortDate(last)}`
  }
  // 월간 보기의 첫 칸은 지난달일 수 있어 둘째 주로 달을 정한다.
  const mid = addDays(start, 10)
  return `${mid.slice(0, 4)}년 ${dateParts(mid).month}월`
}

export function CalendarPage() {
  const today = useToday()
  const project = useActiveProject()
  const settings = useSettings()
  const { subjects, archived, byId } = useSubjects()
  const compact = useIsMobile()
  const tight = useMediaQuery('(max-width: 1099px)')
  const controller = useCalendarController()
  const update = useUpdateTask()
  const updateFixed = useUpdateFixedEvent()

  const from = addDays(project.startDate, -45)
  const to = addDays(project.endDate, 45)
  const tasks = useProjectTasks({ archived: true })
  const [showArchived, setShowArchived] = useState(false)
  const canAdd = subjects.length > 0 && project.status === 'active'
  const fixedEvents = useFixedEvents(from, to)

  const [initialView] = useState<CalendarView>(compact ? 'timeGridDay' : 'timeGridWeek')
  const [range, setRange] = useState(() => ({
    view: initialView,
    start: compact ? today : weekStart(today),
    end: addDays(compact ? today : weekStart(today), compact ? 1 : 7),
  }))
  const [hidden, setHidden] = useState<string[]>([])
  const [editor, setEditor] = useState<{ taskId?: string; fixedId?: string; slot?: TaskSlot } | null>(null)
  /** 끌어 놓은 반복 일정. 어디까지 옮길지 고르기 전에는 바꾸지 않는다. */
  const [moved, setMoved] = useState<
    | { task: StudyTask; patch: Partial<TaskSlot>; change: TaskChange }
    | { event: FixedEvent; patch: Partial<NewFixedEvent>; change: EventChange }
    | null>(null)
  const [adding, setAdding] = useState<'task' | 'fixed'>('task')
  const add = (slot: TaskSlot) => { setAdding('task'); setEditor({ slot }) }

  const isRest = (date: string) => settings.restWeekdays.includes(weekdayOf(date)) || settings.restDates.includes(date)
  const shown = tasks.filter((t) => !hidden.includes(t.subjectId) && (showArchived || !archived.some((s) => s.id === t.subjectId)))
  const editing = tasks.find((t) => t.id === editor?.taskId)
  const editingFixed = fixedEvents.find((e) => e.id === editor?.fixedId)
  const closeMoved = () => setMoved(null)
  const kindTabs = <div className="mb-5"><FilterTabs label="일정 종류" options={[{ value: 'task', label: '공부' }, { value: 'fixed', label: '고정 일정' }]} value={adding} onChange={setAdding} /></div>
  const newSlot: TaskSlot = {
    date: today >= range.start && today < range.end ? today : range.view === 'dayGridMonth' ? `${addDays(range.start, 10).slice(0, 8)}01` : range.start,
    startTime: '09:00', plannedMinutes: 60,
  }

  return (
    <div className="pt-2 md:pt-6 lg:pt-2">
      {/* 넓은 화면에서는 제목과 버튼을 한 줄에 놓아 달력이 쓸 높이를 남긴다. */}
      <div className="lg:flex lg:items-center lg:gap-6">
      <div className="flex items-end justify-between gap-2 max-md:items-center lg:contents">
        <h1 className="text-[1.625rem] leading-tight whitespace-nowrap max-[359px]:text-[1.1875rem] font-semibold tracking-tight md:text-title lg:mr-auto lg:text-[2.5rem]" aria-live="polite">{titleOf(range.view, range.start, range.end)}</h1>
        <div className="flex items-center max-md:-mr-3 md:gap-1 lg:order-1">
          <Button variant="quiet" size="icon" aria-label="이전" onClick={() => controller.prev()}><ChevronLeft size={22} /></Button>
          <Button variant="quiet" className="!px-2 md:!px-3" onClick={() => controller.gotoDate(today)}>오늘</Button>
          <Button variant="quiet" size="icon" aria-label="다음" onClick={() => controller.next()}><ChevronRight size={22} /></Button>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3 lg:contents">
        <FilterTabs label="보기" options={views} value={range.view} onChange={(v) => controller.changeView(v)} />
        <Button onClick={() => add(newSlot)} aria-label="일정 추가" className="max-sm:size-11 max-sm:!px-0 lg:order-2" disabled={!canAdd}><Plus size={19} /><span className="max-sm:sr-only">일정 추가</span></Button>
      </div>
      </div>
      <div role="group" aria-label="과목 필터" className="-mx-5 mt-3 flex gap-1 overflow-x-auto px-5 py-1 [scrollbar-width:none] md:mx-0 md:px-0">
        {subjects.map((s) => {
          const on = !hidden.includes(s.id)
          return (
            <button key={s.id} type="button" title={s.name} aria-pressed={on} onClick={() => setHidden(on ? [...hidden, s.id] : hidden.filter((x) => x !== s.id))} className={`flex h-11 shrink-0 items-center gap-2 rounded-full pr-3 pl-1.5 hover:bg-ink/8 ${on ? 'font-medium' : 'text-muted line-through'}`}>
              <SubjectShape shape={s.shape} color={s.color} fill={on ? 1 : 0} size={24} /><span className="max-w-52 truncate">{s.name}</span>
            </button>
          )
        })}
        {archived.length > 0 && (
          <button type="button" aria-pressed={showArchived} onClick={() => setShowArchived(!showArchived)} className={`flex h-11 shrink-0 items-center gap-2 rounded-full px-3 hover:bg-ink/8 ${showArchived ? 'font-medium' : 'text-muted line-through'}`}>
            <Archive size={20} strokeWidth={1.75} />보관한 과목
          </button>
        )}
      </div>

      {compact && range.view === 'timeGridDay' && (
        <div className="mt-3 grid grid-cols-7 border-b border-ink pb-2">
          {dateRange(weekStart(range.start), addDays(weekStart(range.start), 6)).map((d) => (
            <button key={d} type="button" aria-current={d === range.start ? 'date' : undefined} aria-label={`${shortDate(d)} ${dateParts(d).weekday}`} onClick={() => controller.gotoDate(d)} className="group flex flex-col items-center gap-1 py-1">
              <span className="text-caption text-muted">{weekdayName(weekdayOf(d))}</span>
              <span className="grid size-9 place-items-center rounded-full font-semibold group-aria-[current]:bg-ink group-aria-[current]:text-paper">{dateParts(d).day}</span>
              <span className={`size-1.5 rounded-full ${d === today ? 'bg-ink' : ''}`} />
            </button>
          ))}
        </div>
      )}

      <div className={`mt-4 max-md:-mx-3 ${range.view === 'dayGridMonth' && !compact ? 'month-fit lg:mt-2' : ''}`}>
        <PlanCalendar
          controller={controller} initialView={initialView} initialDate={today} today={today}
          tasks={shown} fixedEvents={fixedEvents} subjectOf={byId} isRest={isRest} compact={compact} tight={tight}
          onRange={(view, start, end) => setRange((r) => (r.view === view && r.start === start && r.end === end ? r : { view, start, end }))}
          onOpenTask={(taskId) => setEditor({ taskId })}
          onPickSlot={(slot, allDay) => {
            // 작은 화면의 월간 보기는 날짜를 고르는 용도다.
            if (compact && allDay) { controller.gotoDate(slot.date); controller.changeView('timeGridDay') }
            else if (canAdd) add(slot)
          }}
          onMove={(taskId, patch) => {
            const task = tasks.find((t) => t.id === taskId)
            if (task?.repeatId) {
              const change = taskChangeOf(task, patch)
              if (change) setMoved({ task, patch, change })
              return false
            }
            update.mutate({ id: taskId, patch })
            return true
          }}
          onOpenFixed={(fixedId) => setEditor({ fixedId })}
          onMoveFixed={(fixedId, patch) => {
            const event = fixedEvents.find((e) => e.id === fixedId)
            if (event?.repeatId) {
              const change = eventChangeOf(event, patch)
              if (change) setMoved({ event, patch, change })
              return false
            }
            updateFixed.mutate({ id: fixedId, patch })
            return true
          }}
        />
      </div>
      <p className="mt-4 text-caption text-muted">일정을 끌면 날짜와 시간이 바뀌어요. 반복 일정은 어디까지 옮길지 골라요. {compact && '휴대전화에서는 길게 누른 뒤 끌어 주세요. '}빗금은 쉬는 날이고, <Link to={routes.settings.path} className="font-medium text-ink underline underline-offset-4">설정</Link>에서 고를 수 있어요.</p>

      {editing && <TaskEditor task={editing} onClose={() => setEditor(null)} />}
      {editingFixed && <FixedEventEditor event={editingFixed} onClose={() => setEditor(null)} />}
      {moved && (
        <Sheet title="반복 일정 수정" onClose={closeMoved}>
          {'task' in moved
            ? <TaskScope task={moved.task} change={moved.change} onClose={closeMoved} onOne={() => { update.mutate({ id: moved.task.id, patch: moved.patch }); closeMoved() }} />
            : <EventScope event={moved.event} change={moved.change} onClose={closeMoved} onOne={() => { updateFixed.mutate({ id: moved.event.id, patch: moved.patch }); closeMoved() }} />}
        </Sheet>
      )}
      {editor?.slot && (adding === 'task'
        ? <TaskEditor slot={editor.slot} top={kindTabs} onClose={() => setEditor(null)} />
        : <FixedEventEditor slot={editor.slot} top={kindTabs} onClose={() => setEditor(null)} />)}
    </div>
  )
}
