/**
 * 반복 일정을 만들거나 한 번에 바꿀 때의 규칙. 화면의 미리보기와 예시 저장소가 함께 쓴다.
 * 학습 일정은 마이그레이션 018의 change_repeated_tasks가 저장 직전에 같은 규칙으로 다시 검사한다.
 */
import { addDays, daysBetween, toMinutes, weekdayOf } from '../lib/date.ts'
import type { FixedEvent, NewFixedEvent, NewTask, Project, Settings, StudyTask, Subject } from './types'

export type RepeatScope = 'one' | BulkScope
export type BulkScope = 'following' | 'all'
/** 바꾸지 않거나 만들지 않는 이유 */
export type RepeatReason =
  | 'done' | 'recorded' | 'locked' | 'replanned' | 'past'
  | 'rest' | 'outside' | 'exam' | 'midnight' | 'overlap' | 'capacity'

/** 미리 본 값. 저장할 때 그대로인지 확인한다. */
export type TaskTarget = Pick<StudyTask, 'id' | 'date' | 'startTime' | 'plannedMinutes'>
export type EventTarget = Pick<FixedEvent, 'id' | 'date' | 'startTime' | 'endTime'>
/** 과목, 자료, 단원은 서로 이어져 있어 하나만 바꿔도 함께 보낸다. */
export type TaskChange = { dayShift?: number } & Partial<Pick<StudyTask, 'startTime' | 'plannedMinutes' | 'title' | 'scope' | 'locked'>>
  & ({ subjectId?: undefined } | { subjectId: string; materialId: string | null; sectionId: string | null })
/** 시작과 끝은 함께 보낸다. */
export type EventChange = { dayShift?: number; title?: string } & ({ startTime?: undefined } | { startTime: string; endTime: string })

/** 일정 값만으로는 알 수 없는 보호 대상 */
export interface RepeatGuards {
  /** 타이머 기록이 한 번이라도 있는 일정 */
  recorded: string[]
  /** 자동 재조정으로 옮긴 일정. 지난 리포트가 원래 날짜의 계획으로 센다. */
  replanned: string[]
}
/** 미리보기 직전에 새로 읽은 것 */
export interface RepeatSource {
  today: string
  project: Pick<Project, 'startDate' | 'endDate' | 'availableMinutes' | 'dayLimits'>
  settings: Pick<Settings, 'restWeekdays' | 'restDates'>
  subjects: Pick<Subject, 'id' | 'examDate' | 'archivedAt'>[]
  tasks: StudyTask[]
  fixedEvents: FixedEvent[]
  guards: RepeatGuards
}

export interface RepeatEntry<T> { target: T; from: string; to: string }
export interface RepeatExclusion { date: string; reason: RepeatReason; /** 겹친 일정의 이름 */ with?: string }
export interface RepeatPlan<T> { targets: RepeatEntry<T>[]; excluded: RepeatExclusion[] }

interface Slot { date: string; start: number; end: number; /** 그날의 공부 시간에 더할 분 */ study: number }
interface Item<T> { target: T; before: Slot | null; after: Slot; label: string; /** 다른 일정과 상관없이 옮길 수 없는 이유 */ problem?: RepeatReason | null }
interface Rules {
  capacity?: (date: string) => number
  allowOverlap?: boolean
}

const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date)
const meets = (a: Slot | null, b: Slot | null) => a !== null && b !== null && a.date === b.date && a.start < b.end && b.start < a.end
/** 전부터 겹쳐 있던 것은 세지 않는다. */
const clash = (a: Pick<Item<unknown>, 'before' | 'after'>, b: Pick<Item<unknown>, 'before' | 'after'>) => meets(a.after, b.after) && !meets(a.before, b.before)

/** 걸리는 일정을 하나씩 빼면서 남은 것이 모두 들어갈 때까지 되풀이한다. 뺀 일정은 원래 자리를 차지한다. */
function settle<T>(items: Item<T>[], others: Item<unknown>[], { capacity, allowOverlap }: Rules): RepeatPlan<T> {
  const excluded: RepeatExclusion[] = []
  const still = [...others]
  let moving: Item<T>[] = []
  const drop = (item: Item<T>, reason: RepeatReason, label?: string) => {
    excluded.push({ date: item.before?.date ?? item.after.date, reason, with: label })
    if (item.before) still.push({ ...item, after: item.before })
  }
  for (const item of items) {
    if (item.problem) drop(item, item.problem)
    else moving.push(item)
  }

  const next = (): [Item<T>, RepeatReason, string?] | null => {
    const byDay = new Map<string, Item<unknown>[]>()
    for (const item of [...still, ...moving]) byDay.set(item.after.date, [...(byDay.get(item.after.date) ?? []), item])
    const fixed = new Set<Item<unknown>>(still)
    if (!allowOverlap) {
      for (const item of moving) {
        const other = byDay.get(item.after.date)!.find((o) => fixed.has(o) && clash(item, o))
        if (other) return [item, 'overlap', other.label]
      }
    }
    const was = new Map<string, number>()
    for (const { before } of [...still, ...moving]) if (before) was.set(before.date, (was.get(before.date) ?? 0) + before.study)
    for (const item of [...moving].reverse()) {
      const { date } = item.after
      const onDay = byDay.get(date)!
      const other = allowOverlap ? undefined : onDay.find((o) => o !== item && clash(item, o))
      if (other) return [item, 'overlap', other.label]
      const changed = item.before?.date !== date || item.before.study !== item.after.study
      if (capacity && changed && onDay.reduce((sum, o) => sum + o.after.study, 0) > Math.max(capacity(date), was.get(date) ?? 0)) return [item, 'capacity']
    }
    return null
  }
  for (let found = next(); found; found = next()) {
    const [item, reason, label] = found
    moving = moving.filter((m) => m !== item)
    drop(item, reason, label)
  }
  return {
    targets: moving.map(({ target, before, after }) => ({ target, from: before?.date ?? after.date, to: after.date })),
    excluded: excluded.sort(byDate),
  }
}

const taskSlot = (t: Pick<StudyTask, 'date' | 'startTime' | 'plannedMinutes'>): Slot =>
  ({ date: t.date, start: toMinutes(t.startTime), end: toMinutes(t.startTime) + t.plannedMinutes, study: t.plannedMinutes })
const eventSlot = (e: Pick<FixedEvent, 'date' | 'startTime' | 'endTime'>): Slot =>
  ({ date: e.date, start: toMinutes(e.startTime), end: toMinutes(e.endTime), study: 0 })
const stay = <T extends { title: string }>(x: T, slot: Slot): Item<T> => ({ target: x, before: slot, after: slot, label: x.title })

/** 바뀌지 않고 시간을 차지하는 일정. 보관한 과목의 남은 일정은 화면에 없으므로 빈 시간으로 본다. */
function occupied({ tasks, fixedEvents, subjects }: RepeatSource, skip: Set<string>): Item<unknown>[] {
  const archived = new Set(subjects.filter((s) => s.archivedAt).map((s) => s.id))
  return [
    ...tasks.filter((t) => !skip.has(t.id) && (t.done || !archived.has(t.subjectId))).map((t) => stay(t, taskSlot(t))),
    ...fixedEvents.filter((e) => !skip.has(e.id)).map((e) => stay(e, eventSlot(e))),
  ]
}
const capacityOf = ({ project }: RepeatSource) => (date: string) => Math.min(1440, project.availableMinutes?.[weekdayOf(date)] ?? 1440, project.dayLimits?.[date] ?? 1440)
/** 날짜만으로 정해지는 규칙. before가 없으면 새로 만드는 일정이다. */
function dayProblem({ project, settings, subjects, today }: RepeatSource, subjectId: string, after: Slot, before: Slot | null, newSubject = false): RepeatReason | null {
  const moved = before?.date !== after.date
  if (moved) {
    const first = before && today > project.startDate ? today : project.startDate
    if (after.date < first || after.date > project.endDate) return 'outside'
    if (settings.restDates.includes(after.date) || settings.restWeekdays.includes(weekdayOf(after.date))) return 'rest'
  }
  const exam = subjects.find((s) => s.id === subjectId)?.examDate
  if ((moved || newSubject) && exam && after.date > exam) return 'exam'
  return after.end >= 1440 && after.end > (before?.end ?? 0) ? 'midnight' : null
}

/** 반복으로 만들 날짜. 만들 수 없는 날은 이유와 함께 뺀다. */
export function planNewTasks(source: RepeatSource, input: Pick<NewTask, 'subjectId' | 'title' | 'startTime' | 'plannedMinutes'>, dates: string[]): RepeatPlan<string> {
  const items = dates.map((date) => {
    const after = taskSlot({ ...input, date })
    return { target: date, before: null, after, label: input.title, problem: dayProblem(source, input.subjectId, after, null) }
  })
  return settle(items, occupied(source, new Set()), { capacity: capacityOf(source) })
}
/** 고정 일정은 공부가 아니므로 쉬는 날에도 만든다. */
export function planNewEvents(source: RepeatSource, input: NewFixedEvent, dates: string[], allowOverlap: boolean): RepeatPlan<string> {
  const items = dates.map((date) => ({ target: date, before: null, after: eventSlot({ ...input, date }), label: input.title }))
  return settle(items, occupied(source, new Set()), { allowOverlap })
}

const inScope = <T extends { id: string; date: string; startTime: string; repeatId?: string | null }>(list: T[], anchor: T, scope: BulkScope) =>
  list.filter((x) => anchor.repeatId && x.repeatId === anchor.repeatId && (scope === 'all' || x.date >= anchor.date))
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))

/** 일괄 변경에서 지키는 일정. 공부 기록과 지난 달성률이 달라지지 않게 한다. */
function protectedBy(t: StudyTask, { guards, today }: RepeatSource): RepeatReason | null {
  if (t.done) return 'done'
  if (t.studiedSeconds + t.loggedSeconds > 0 || guards.recorded.includes(t.id)) return 'recorded'
  if (t.locked) return 'locked'
  if (guards.replanned.includes(t.id)) return 'replanned'
  return t.date < today ? 'past' : null
}

/** 학습 일정의 일괄 변경. change가 null이면 삭제다. */
export function planTasks(source: RepeatSource, anchor: StudyTask, scope: BulkScope, change: TaskChange | null): RepeatPlan<TaskTarget> {
  const kept: RepeatExclusion[] = []
  const open = inScope(source.tasks, anchor, scope).filter((t) => {
    const reason = protectedBy(t, source)
    if (reason) kept.push({ date: t.date, reason })
    return !reason
  })
  const items = open.map((t): Item<TaskTarget> => {
    const before = taskSlot(t)
    const { dayShift = 0, startTime = t.startTime, plannedMinutes = t.plannedMinutes, subjectId } = change ?? {}
    const after = taskSlot({ date: addDays(t.date, dayShift), startTime, plannedMinutes })
    return {
      target: { id: t.id, date: t.date, startTime: t.startTime, plannedMinutes: t.plannedMinutes }, before, after, label: t.title,
      problem: change && dayProblem(source, subjectId ?? t.subjectId, after, before, subjectId !== undefined),
    }
  })
  const plan = settle(items, occupied(source, new Set(open.map((t) => t.id))), change ? { capacity: capacityOf(source) } : { allowOverlap: true })
  return { ...plan, excluded: [...kept, ...plan.excluded].sort(byDate) }
}
/** 고정 일정의 일괄 변경. 지켜야 할 기록이 없어 새로 겹치는 날만 뺀다. */
export function planEvents(source: RepeatSource, anchor: FixedEvent, scope: BulkScope, change: EventChange | null, allowOverlap: boolean): RepeatPlan<EventTarget> {
  const open = inScope(source.fixedEvents, anchor, scope)
  const items = open.map((e): Item<EventTarget> => {
    const times = change?.startTime === undefined ? e : change
    return {
      target: { id: e.id, date: e.date, startTime: e.startTime, endTime: e.endTime }, before: eventSlot(e), label: e.title,
      after: eventSlot({ date: addDays(e.date, change?.dayShift ?? 0), startTime: times.startTime, endTime: times.endTime }),
    }
  })
  return settle(items, occupied(source, new Set(open.map((e) => e.id))), { allowOverlap: allowOverlap || !change })
}

/** 편집 창에서 실제로 고친 것만 남긴다. 따로 고쳐 둔 일정의 다른 값을 덮어쓰지 않는다. 고친 것이 없으면 null */
export function taskChangeOf(before: StudyTask, after: Partial<NewTask>): TaskChange | null {
  const change: Record<string, unknown> = {}
  if (after.date && after.date !== before.date) change.dayShift = daysBetween(before.date, after.date)
  for (const key of ['startTime', 'plannedMinutes', 'title', 'scope'] as const) if (after[key] !== undefined && after[key] !== before[key]) change[key] = after[key]
  if (after.locked !== undefined && after.locked !== Boolean(before.locked)) change.locked = after.locked
  const links = ['subjectId', 'materialId', 'sectionId'] as const
  if (links.some((key) => key in after && (after[key] ?? null) !== (before[key] ?? null))) {
    const now = { ...before, ...after }
    Object.assign(change, { subjectId: now.subjectId, materialId: now.materialId ?? null, sectionId: now.sectionId ?? null })
  }
  return Object.keys(change).length ? change as TaskChange : null
}
export function eventChangeOf(before: FixedEvent, after: Partial<NewFixedEvent>): EventChange | null {
  const now = { ...before, ...after }
  const change = {
    ...(now.date !== before.date && { dayShift: daysBetween(before.date, now.date) }),
    ...(now.title !== before.title && { title: now.title }),
    ...((now.startTime !== before.startTime || now.endTime !== before.endTime) && { startTime: now.startTime, endTime: now.endTime }),
  }
  return Object.keys(change).length ? change as EventChange : null
}
