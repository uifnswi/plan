/**
 * 대화로 받은 요청을 일정에 적용한다. 네트워크와 데이터베이스를 쓰지 않고, 바뀔 내용만 계산한다.
 *
 * AI는 아래 Op 가운데 무엇을 할지만 고른다. 어느 일정을 어디로 옮길지, 몇 분이 늘고 주는지는 모두 여기에서 정한다.
 * 완료했거나 잠겼거나 공부 기록이 있는 일정은 자리만 차지하고 바뀌지 않는다.
 */
import { weeklyGoal } from '../_shared/planEntries.ts'
import { addDays, byItem, clip, escaped, fallbackPace, hours, isRest, open, pace, SHORTEST, stockOf, toMinutes, toTime, up5, weekday, weekOf, type PlanData, type PlanMaterial, type PlanSubject, type PlanTask, type Stock } from './plan.ts'

export interface ChatTask extends PlanTask { id: string; title: string; locked: boolean; /** 타이머 기록이 한 번이라도 있다. */ recorded: boolean }
export interface ChatData extends Omit<PlanData, 'tasks'> { tasks: ChatTask[] }

export type GoalField = 'goal' | 'currentLevel' | 'note' | 'priority' | 'minimumFrequency' | 'examDate'
/** 날짜와 ID를 모두 확인한 요청. 저장해 두고 나중에 AI 없이 다시 계산할 수 있다. */
export type Op =
  | { op: 'limit'; from: string; to: string; minutes: number }
  | { op: 'rest'; from: string; to: string }
  | { op: 'open'; from: string; to: string }
  | { op: 'overdue'; from: string; to: string }
  | { op: 'move'; tasks: string[]; date?: string; time?: string; minutes?: number }
  | { op: 'weight'; subjectId: string; materialId?: string; topic?: string; percent: number; from: string; to: string }
  | { op: 'goal'; subjectId: string; field: GoalField; value: string | number | null }

export interface Slot { date: string; startTime: string; plannedMinutes: number; scope: string }
export interface Change {
  kind: 'move' | 'resize' | 'add' | 'remove'
  /** 새 일정이면 저장할 때 쓸 ID */
  taskId: string
  subjectId: string; materialId: string | null; sectionId: string | null; title: string
  before: Slot | null
  after: Slot | null
  why: string
}
export interface SubjectChange { subjectId: string; field: GoalField; before: string | number | null; after: string | number | null }
export interface Adjustment {
  kind: 'change'
  today: string
  ops: Op[]
  /** 변경 기록에 남기는 짧은 이름 */
  label: string
  /** once: 이번 일정만, lasting: 과목의 목표 설정도 바뀐다 */
  scope: 'once' | 'lasting'
  changes: Change[]
  subjects: SubjectChange[]
  restDates: { add: string[]; remove: string[] }
  dayLimits: { date: string; before: number | null; after: number | null }[]
  /** 공부 시간이 달라지는 날 */
  days: { date: string; before: number; after: number; limit: number }[]
  /** 오늘부터의 계획 시간이 달라지는 과목 */
  minutes: { subjectId: string; before: number; after: number }[]
  /** 서버가 계산한 결과와 주의할 점 */
  notes: string[]
  /** 요일별 한도를 정하지 않았을 때 넘기지 않은 하루 최대 시간 */
  usualLimit: number
}

const HORIZON = 5 // 분 단위
const fiveDown = (n: number) => Math.floor(n / HORIZON) * HORIZON
const dayName = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일`
const span = (from: string, to: string) => (from === to ? dayName(from) : `${dayName(from)}~${from.slice(0, 7) === to.slice(0, 7) ? `${Number(to.slice(8))}일` : dayName(to)}`)
const until = (from: string, to: string) => { const days: string[] = []; for (let d = from; d <= to && days.length < 800; d = addDays(d, 1)) days.push(d); return days }

/** 범위를 적은 글에서 쪽이나 강의 번호. 하나로 읽히지 않으면 null */
function rangeOf(scope: string, unit: string) {
  const found = unit ? [...scope.matchAll(new RegExp(String.raw`(\d+)\s*[~\-–—∼～]\s*(\d+)(\s*${escaped(unit)})`, 'g'))] : []
  if (found.length !== 1) return null
  const [all, a, b] = found[0]!
  return Number(b) >= Number(a) ? { text: all, from: Number(a), to: Number(b) } : null
}

interface Item {
  id: string
  base: ChatTask | null
  subjectId: string; materialId: string | null; sectionId: string | null; title: string
  scope: string; date: string; startTime: string; plannedMinutes: number
  guarded: boolean
  /** 목차 순서. 처음 날짜와 시각이며 옮겨도 그대로다. */
  order: string
  /** 잠시 들어 올렸거나 뺀 일정 */
  off: boolean
  why: string
}
const at = (i: { date: string; startTime: string }) => `${i.date} ${i.startTime}`

class Board {
  items: Item[]
  data: ChatData
  today: string
  first: string
  usualLimit: number
  private opens: number
  private events = new Map<string, [number, number][]>()
  private made = 0
  constructor(data: ChatData, today: string) {
    this.data = data
    this.today = today
    /** 오늘은 몇 시인지 모르므로 저절로 옮기는 일정은 내일부터 놓는다. */
    this.first = [addDays(today, 1), data.project.startDate].sort()[1]!
    const subjects = new Map(data.subjects.map((s) => [s.id, s]))
    this.items = data.tasks.filter((t) => subjects.has(t.subjectId) && (t.done || !subjects.get(t.subjectId)!.archivedAt)).map((t) => ({
      id: t.id, base: t, subjectId: t.subjectId, materialId: t.materialId, sectionId: t.sectionId, title: t.title, scope: t.scope, date: t.date, startTime: t.startTime, plannedMinutes: t.plannedMinutes,
      guarded: t.done || t.locked || t.recorded || t.studiedSeconds > 0 || t.loggedSeconds > 0, order: at(t), off: false, why: '',
    }))
    for (const e of data.events) this.events.set(e.date, [...this.events.get(e.date) ?? [], [toMinutes(e.startTime), toMinutes(e.endTime)]])
    const sums = new Map<string, number>()
    for (const i of this.items) sums.set(i.date, (sums.get(i.date) ?? 0) + i.plannedMinutes)
    this.usualLimit = Math.max(120, ...sums.values())
    this.opens = Math.min(540, ...this.items.filter((i) => i.date >= today).map((i) => toMinutes(i.startTime)))
  }
  subject(id: string) { return this.data.subjects.find((s) => s.id === id)! }
  material(id: string | null) { return this.data.materials.find((m) => m.id === id) }
  on(date: string) { return this.items.filter((i) => !i.off && i.date === date) }
  total(date: string) { return this.on(date).reduce((sum, i) => sum + i.plannedMinutes, 0) }
  limit(date: string) { return isRest(this.data as unknown as PlanData, date) ? 0 : this.data.project.dayLimits?.[date] ?? this.data.project.availableMinutes?.[weekday(date)] ?? this.usualLimit }
  /** 시험 전날과 프로젝트 마지막 날 가운데 이른 날 */
  deadline(subjectId: string) {
    const exam = this.subject(subjectId).examDate
    return [this.data.project.endDate, ...(exam ? [addDays(exam, -1)] : [])].sort()[0]!
  }
  /** 바꿀 수 있는 앞으로의 일정 */
  movable(from: string, to: string) { return this.items.filter((i) => !i.off && !i.guarded && i.date >= from && i.date <= to) }
  studyDays(from: string, to: string) { return until(from, to).filter((d) => this.limit(d) > 0) }

  /** 그날 minutes를 넣을 수 있는 시각 가운데 prefer에 가장 가까운 것 */
  private fit(date: string, minutes: number, prefer: number, min = 0, max = 1440): string | null {
    if (this.total(date) + minutes > this.limit(date)) return null
    const busy = [...this.on(date).map((i): [number, number] => [toMinutes(i.startTime), toMinutes(i.startTime) + i.plannedMinutes]), ...this.events.get(date) ?? []].sort((a, b) => a[0] - b[0])
    let best: number | null = null
    let from = Math.max(Math.min(this.opens, prefer), min)
    for (const [a, b] of [...busy, [Math.min(1435, max), 1440] as [number, number]]) {
      const to = Math.min(a, 1435, max)
      if (to - from >= minutes) {
        const start = Math.min(Math.max(prefer, from), to - minutes)
        if (best === null || Math.abs(start - prefer) < Math.abs(best - prefer)) best = start
      }
      from = Math.max(from, b)
    }
    return best === null ? null : toTime(best)
  }

  /** 같은 자료의 앞뒤 일정. 문제 풀이처럼 순서가 없는 자료는 보지 않는다. */
  private around(item: Item) {
    const m = this.material(item.materialId)
    if (!m || m.kind === 'coding') return { before: [], after: [] as Item[] }
    const same = this.items.filter((i) => i !== item && !i.off && i.materialId === item.materialId && !i.base?.done)
    return { before: same.filter((i) => i.order < item.order), after: same.filter((i) => i.order > item.order && i.date >= this.today) }
  }

  /** 목차 순서를 지키면서 from~to에서 가까운 빈자리에 놓는다. 먼저 prefer부터 뒤로, 없으면 앞으로 찾는다. */
  place(item: Item, from: string, to: string, prefer: string): boolean {
    const { before, after } = this.around(item)
    const low = before.map((i) => `${i.date} ${toTime(Math.min(1439, toMinutes(i.startTime) + i.plannedMinutes))}`).sort().at(-1) ?? ''
    const high = after.map(at).sort()[0] ?? '9999-12-31 24:00'
    const start = [from, low.slice(0, 10)].sort()[1]!
    const end = [to, high.slice(0, 10)].sort()[0]!
    if (start > end) return false
    const days = until(start, end)
    for (const date of [...days.filter((d) => d >= prefer), ...days.filter((d) => d < prefer).reverse()]) {
      const time = this.fit(date, item.plannedMinutes, toMinutes(item.startTime), date === low.slice(0, 10) ? toMinutes(low.slice(11)) : 0, date === high.slice(0, 10) ? toMinutes(high.slice(11)) : 1440)
      if (time) { Object.assign(item, { date, startTime: time, off: false }); return true }
    }
    return false
  }

  /**
   * 빈자리가 없으면 같은 자료의 다음 일정 자리에 넣고, 밀린 일정을 차례로 뒤로 옮긴다. 그래야 앞 범위를 나중에 공부하지 않는다.
   * 끝까지 들어가지 않은 마지막 일정을 돌려준다.
   */
  settle(item: Item, from: string, to: string, prefer: string): Item | null {
    if (this.place(item, from, to, prefer)) return null
    const next = this.around(item).after.sort((a, b) => a.order.localeCompare(b.order))[0]
    if (!next || next.guarded || next.date < from) return item
    next.off = true
    if (!this.place(item, from, [to, next.date].sort()[1]!, next.date)) { next.off = false; return item }
    item.why ||= '순서를 지키려고 뒤로 옮겨요'
    next.why ||= '앞 일정이 밀려 순서대로 뒤로 옮겨요'
    return this.settle(next, from, [to, this.deadline(next.subjectId)].sort()[1]!, next.date)
  }

  add(from: Omit<Item, 'id' | 'base' | 'guarded' | 'off'> & { off?: boolean }) {
    const item: Item = { off: false, ...from, id: `new-${++this.made}`, base: null, guarded: false }
    this.items.push(item)
    return item
  }

  /** 여러 일정을 옮겨 보고, 안 되면 그대로 되돌린다. */
  attempt(run: () => boolean) {
    const saved = this.items.map((i) => ({ ...i }))
    const list = this.items
    if (run()) return true
    list.length = saved.length
    list.forEach((i, n) => Object.assign(i, saved[n]))
    return false
  }
}

/** 일정을 minutes만 남기고, 나머지를 새 일정으로 나눈다. 나눌 수 없는 강의와 분량은 그대로 둔다. */
function split(board: Board, item: Item, minutes: number): Item | null {
  const keep = fiveDown(minutes)
  if (item.sectionId || keep < SHORTEST || item.plannedMinutes - keep < 10) return null
  const range = rangeOf(item.scope, board.material(item.materialId)?.unit ?? '')
  let scopes: [string, string] = [item.scope, item.scope]
  if (range) {
    const units = range.to - range.from + 1
    const first = Math.floor((units * keep) / item.plannedMinutes)
    if (first < 1 || first >= units) return null
    const unit = board.material(item.materialId)!.unit
    const part = (a: number, b: number) => item.scope.replace(range.text, a === b ? `${a}${unit}` : `${a}~${b}${unit}`)
    scopes = [part(range.from, range.from + first - 1), part(range.from + first, range.to)]
  } else if (item.materialId && /\d/.test(item.scope)) return null
  const rest = board.add({
    subjectId: item.subjectId, materialId: item.materialId, sectionId: null, title: item.title, scope: scopes[1], date: item.date, startTime: item.startTime,
    plannedMinutes: item.plannedMinutes - keep, order: `${item.order}+`, off: true, why: '줄인 만큼 다른 날에 이어서 해요',
  })
  Object.assign(item, { plannedMinutes: keep, scope: scopes[0] })
  return rest
}

/** 제목에 topic이 들어 있는 남은 단원만 공부하도록 자료를 바꿔 본다. 맞는 단원이 없으면 null. 없는 단원을 만들지 않는다. */
export function focused(data: PlanData, m: PlanMaterial, topic: string): PlanMaterial | null {
  const word = topic.trim().toLowerCase()
  if (!word) return null
  const done = new Set(data.tasks.filter((t) => t.materialId === m.id && t.done && t.sectionId).map((t) => t.sectionId))
  const hit = m.sections.filter((s) => s.title.toLowerCase().includes(word) && !s.done && !done.has(s.id))
  if (!hit.length) return null
  if (byItem(m)) return { ...m, sections: m.sections.map((s) => (hit.includes(s) ? s : { ...s, done: true })) }
  const ranges = hit.flatMap((s) => { const r = /(\d+)\s*[~\-–—∼～]\s*(\d+)/.exec(s.range ?? ''); return r ? [{ s, from: Number(r[1]), to: Number(r[2]) }] : [] }).sort((a, b) => a.from - b.from)
  if (!ranges.length) return null
  // 고른 단원 사이의 나머지 쪽은 끝낸 것처럼 건너뛴다.
  const gaps: PlanMaterial['sections'] = []
  let from = 1
  for (const r of [...ranges, { from: m.total + 1, to: m.total + 1 }]) { if (r.from > from) gaps.push({ id: `gap-${from}`, title: '', range: `${from}~${r.from - 1}`, done: true }); from = Math.max(from, r.to + 1) }
  return { ...m, sections: [...ranges.map((r) => r.s), ...gaps] }
}

/** 밀린 일정의 분량을 이미 끝냈거나 앞으로의 일정에 다시 넣었는가 */
function alreadyCovered(board: Board, item: Item) {
  const m = board.material(item.materialId)
  if (!m) return false
  const others = board.items.filter((i) => i !== item && i.materialId === m.id && (i.base?.done || i.date >= board.today))
  if (item.sectionId) return m.sections.some((s) => s.id === item.sectionId && s.done) || others.some((i) => i.sectionId === item.sectionId)
  const range = m.kind === 'coding' ? null : rangeOf(item.scope, m.unit)
  return Boolean(range && (range.to <= m.completed || others.some((i) => { const r = rangeOf(i.scope, m.unit); return r && r.from <= range.from && r.to >= range.to })))
}

export function adjust(source: ChatData, today: string, ops: Op[], newId: () => string = () => crypto.randomUUID()): Adjustment {
  const data = structuredClone(source)
  data.project.dayLimits ??= {}
  const board = new Board(data, today)
  const totals = () => new Map(board.items.filter((i) => !i.off && i.date >= today && !i.base?.done).reduce((map, i) => map.set(i.subjectId, (map.get(i.subjectId) ?? 0) + i.plannedMinutes), new Map<string, number>()))
  const [minutesBefore, daysBefore] = [totals(), new Map<string, number>()]
  for (const i of board.items) daysBefore.set(i.date, (daysBefore.get(i.date) ?? 0) + i.plannedMinutes)
  const labels: string[] = []
  const notes: string[] = []
  const subjects: SubjectChange[] = []
  const rest = { add: new Set<string>(), remove: new Set<string>() }
  const limits = new Map<string, { before: number | null; after: number | null }>()
  const nameOf = (id: string) => board.subject(id).name
  const urgency = (a: Item, b: Item) => board.deadline(a.subjectId).localeCompare(board.deadline(b.subjectId)) || board.subject(a.subjectId).priority - board.subject(b.subjectId).priority || a.order.localeCompare(b.order)
  const guardedNote = (from: string, to: string) => {
    const kept = board.items.filter((i) => !i.off && i.guarded && !i.base!.done && i.date >= from && i.date <= to).length
    if (kept) notes.push(`${span(from, to)}의 잠긴 일정이나 공부 기록이 있는 일정 ${kept}개는 그대로 뒀어요.`)
  }
  /** 들어 올린 일정을 가까운 날에 놓는다. 자리가 없으면 계획에서 뺀다. */
  const rehome = (lifted: Item[], why: string) => {
    for (const item of lifted.sort(urgency)) {
      item.why = item.base ? why : item.why
      const left = board.settle(item, board.first, board.deadline(item.subjectId), item.date)
      if (left) { left.off = true; left.why = '마감 전에 들어갈 빈 시간이 없어요' }
    }
  }
  const setLimit = (date: string, after: number | null) => {
    const before = limits.get(date)?.before ?? source.project.dayLimits?.[date] ?? null
    limits.set(date, { before, after })
    if (after === null) delete data.project.dayLimits![date]; else data.project.dayLimits![date] = after
  }
  const setGoal = (s: PlanSubject, field: GoalField, value: string | number | null) => {
    const old = subjects.find((x) => x.subjectId === s.id && x.field === field)
    if (old) old.after = value; else subjects.push({ subjectId: s.id, field, before: s[field], after: value })
    Object.assign(s, { [field]: value })
  }

  for (const op of ops) {
    if (op.op === 'limit') {
      labels.push(`${span(op.from, op.to)} ${hours(op.minutes)}까지만 공부`)
      const lifted: Item[] = []
      for (const date of until(op.from, op.to)) {
        if (isRest(data as unknown as PlanData, date)) { notes.push(`${dayName(date)}은 이미 쉬는 날이에요.`); continue }
        setLimit(date, op.minutes)
        const mine = board.on(date)
        let budget = op.minutes - mine.filter((i) => i.guarded).reduce((sum, i) => sum + i.plannedMinutes, 0)
        if (budget < 0) notes.push(`${dayName(date)}에는 바꿀 수 없는 일정만 ${hours(op.minutes - budget)}이라 ${hours(op.minutes)}을 넘어요.`)
        for (const i of mine.filter((x) => !x.guarded).sort(urgency)) {
          if (i.plannedMinutes <= budget) { budget -= i.plannedMinutes; continue }
          const cut = budget >= SHORTEST ? split(board, i, budget) : null
          if (cut) { i.why = '하루 한도에 맞춰 줄여요'; lifted.push(cut); budget = 0 } else { i.off = true; lifted.push(i) }
        }
      }
      guardedNote(op.from, op.to)
      rehome(lifted, '그날 공부할 수 있는 시간을 넘어요')
    } else if (op.op === 'rest') {
      labels.push(`${span(op.from, op.to)} 쉬기`)
      const lifted: Item[] = []
      for (const date of until(op.from, op.to)) {
        if (!isRest(data as unknown as PlanData, date)) { data.settings.restDates.push(date); rest.add.add(date); rest.remove.delete(date) }
        for (const i of board.movable(date, date)) { i.off = true; lifted.push(i) }
      }
      if (!rest.add.size && !lifted.length) notes.push(`${span(op.from, op.to)}은 이미 쉬는 날이고 옮길 일정도 없어요.`)
      guardedNote(op.from, op.to)
      rehome(lifted, '쉬는 날이라 옮겨요')
    } else if (op.op === 'open') {
      labels.push(`${span(op.from, op.to)}의 쉬는 날과 한도 풀기`)
      for (const date of until(op.from, op.to)) {
        if (data.settings.restDates.includes(date)) {
          data.settings.restDates = data.settings.restDates.filter((d) => d !== date)
          if (!rest.add.delete(date)) rest.remove.add(date)
        } else if (data.settings.restWeekdays.includes(weekday(date))) notes.push(`${dayName(date)}은 매주 쉬는 요일이라 그대로예요. 설정에서 바꿀 수 있어요.`)
        if (data.project.dayLimits![date] !== undefined) setLimit(date, null)
      }
      notes.push('이미 옮긴 일정은 되돌리지 않아요. 되돌리려면 바꾼 기록에서 되돌리기를 눌러 주세요.')
    } else if (op.op === 'overdue') {
      labels.push(`밀린 일정을 ${dayName(op.to)}까지 다시 배치`)
      const late = board.items.filter((i) => !i.off && i.date < today && !i.base?.done).sort(urgency)
      const kept = late.filter((i) => i.guarded)
      const covered = late.filter((i) => !i.guarded && alreadyCovered(board, i))
      let stuck = 0
      let minutes = 0
      // 먼저 모두 들어 올려야 뒤에 밀린 일정이 앞 일정의 자리를 막지 않는다.
      const moving = late.filter((i) => !i.guarded && !covered.includes(i))
      for (const i of moving) i.off = true
      for (const i of moving) {
        const to = [op.to, board.deadline(i.subjectId)].sort()[0]!
        const from = [board.first, op.from].sort()[1]!
        const done = from <= to && board.attempt(() => { i.why = '밀린 일정을 다시 배치해요'; return board.settle(i, from, to, from) === null })
        if (!done) { stuck++; minutes += i.plannedMinutes; i.why = 'stuck' }
      }
      for (const i of moving) if (i.why === 'stuck') Object.assign(i, { off: false, why: '' })
      if (!late.length) notes.push('밀린 일정이 없어요.')
      if (stuck) notes.push(`밀린 일정 ${stuck}개(${hours(minutes)})는 ${dayName(op.to)}까지 빈 시간이 없어 그대로 뒀어요. 기간을 늘리거나 하루 공부 시간을 늘려야 넣을 수 있어요.`)
      if (covered.length) notes.push(`밀린 일정 ${covered.length}개는 이미 끝냈거나 앞으로의 일정에 다시 들어 있어 옮기지 않았어요.`)
      if (kept.length) notes.push(`잠겼거나 공부를 시작한 밀린 일정 ${kept.length}개는 그대로 뒀어요.`)
    } else if (op.op === 'move') {
      const chosen = op.tasks.flatMap((id) => board.items.find((i) => i.id === id && !i.off) ?? [])
      const free = chosen.filter((i) => !i.guarded)
      labels.push(free.length === 1 ? `${nameOf(free[0]!.subjectId)} 일정 바꾸기` : `일정 ${free.length}개 바꾸기`)
      if (free.length < op.tasks.length) notes.push(`완료했거나 잠겼거나 공부 기록이 있는 일정 ${op.tasks.length - free.length}개는 바꾸지 않았어요.`)
      for (const i of free) {
        const old = { ...i }
        const date = op.date ?? i.date
        const ok = board.attempt(() => {
          if (op.minutes && op.minutes < i.plannedMinutes) { const cut = split(board, i, op.minutes); if (!cut) i.plannedMinutes = op.minutes; else rehome([cut], '') }
          else if (op.minutes) i.plannedMinutes = op.minutes
          i.off = true
          i.why = '요청한 대로 바꿔요'
          if (op.time) i.startTime = op.time
          // 사용자가 정한 날짜라 목차 순서보다 먼저 지킨다.
          const order = i.materialId
          i.materialId = null
          const placed = date >= today && date <= data.project.endDate && board.place(i, date, date, date)
          i.materialId = order
          return placed
        })
        if (!ok) notes.push(`${nameOf(old.subjectId)} 일정은 ${dayName(date)}에 넣을 수 없어 그대로 뒀어요. 쉬는 날이거나 그날의 빈 시간과 하루 한도를 넘어요.`)
        else if (op.time && i.startTime !== op.time) notes.push(`${dayName(date)} ${op.time}에는 다른 일정이 있어 가장 가까운 ${i.startTime}에 넣었어요.`)
      }
    } else if (op.op === 'weight') {
      weigh(board, op, labels, notes)
    } else {
      const s = board.subject(op.subjectId)
      const names: Record<GoalField, string> = { goal: '목표', currentLevel: '현재 실력', note: '추가 요구사항', priority: '우선순위', minimumFrequency: '최소 학습 빈도', examDate: '시험일' }
      const before = s[op.field]
      const value = op.field === 'note' && before && !String(before).includes(String(op.value)) ? `${before}\n${op.value}` : op.value
      if (before === value) { notes.push(`${s.name}의 ${names[op.field]}는 이미 그 값이에요.`); continue }
      const oldDeadline = board.deadline(s.id)
      setGoal(s, op.field, value)
      labels.push(op.field === 'examDate' ? `${s.name} 시험일을 ${op.value ? `${dayName(String(op.value))}로` : '없음으로'} 변경` : `${s.name} ${names[op.field]} 변경`)
      if (op.field === 'examDate') {
        const deadline = board.deadline(s.id)
        const lifted = board.movable(board.first, data.project.endDate).filter((i) => i.subjectId === s.id && i.date > deadline)
        for (const i of lifted) i.off = true
        // 시험 직전의 복습과 실전 연습은 시험을 따라 옮긴다.
        const days = before && op.value ? Math.round((Date.parse(String(op.value)) - Date.parse(String(before))) / 86_400_000) : 0
        if (days > 0) {
          for (const i of board.movable(addDays(oldDeadline, -9), oldDeadline).filter((x) => x.subjectId === s.id && !x.materialId && x.date >= board.first).reverse()) {
            const target = [addDays(i.date, days), deadline].sort()[0]!
            if (target > i.date) board.attempt(() => { i.off = true; i.why = '시험일에 맞춰 시험 직전 복습을 옮겨요'; return board.place(i, addDays(i.date, 1), deadline, target) })
          }
        }
        for (const i of lifted) i.date = deadline
        rehome(lifted, '새 시험일보다 늦은 일정이라 앞으로 옮겨요')
        if (op.value && String(op.value) > data.project.endDate) notes.push(`시험일(${dayName(String(op.value))})이 프로젝트의 마지막 날(${dayName(data.project.endDate)})보다 늦어요. 프로젝트가 끝난 뒤에도 시험일까지 이어서 공부하면 돼요.`)
      } else if (op.field === 'minimumFrequency') fillFrequency(board, s, notes)
      else if (op.field !== 'note') notes.push('이 설정은 다음에 일정을 만들거나 다시 배치할 때부터 반영돼요.')
    }
  }

  // ───────── 달라진 것만 모은다 ─────────
  const slot = (i: { date: string; startTime: string; plannedMinutes: number; scope: string }): Slot => ({ date: i.date, startTime: i.startTime, plannedMinutes: i.plannedMinutes, scope: i.scope })
  const changes = board.items.flatMap((i): Change[] => {
    const before = i.base && slot(i.base)
    const after = i.off ? null : slot(i)
    if (!before && !after) return []
    const same = before && after && (Object.keys(before) as (keyof Slot)[]).every((k) => before[k] === after[k])
    if (same) return []
    const kind = !before ? 'add' : !after ? 'remove' : before.date === after.date && before.startTime === after.startTime ? 'resize' : 'move'
    return [{ kind, taskId: i.base ? i.id : newId(), subjectId: i.subjectId, materialId: i.materialId, sectionId: i.sectionId, title: i.title, before, after, why: i.why || '자리를 비우려고 옮겨요' }]
  }).sort((a, b) => at((a.after ?? a.before)!).localeCompare(at((b.after ?? b.before)!)))

  const gone = changes.filter((c) => c.kind === 'remove')
  if (gone.length) notes.push(`일정 ${gone.length}개(${hours(gone.reduce((sum, c) => sum + c.before!.plannedMinutes, 0))})는 계획에서 빠져요. 그 분량은 자료에 남아 있어, 시간이 나면 다시 넣을 수 있어요.`)
  for (const s of open(data as unknown as PlanData)) {
    const goal = weeklyGoal(s.minimumFrequency)
    const low = goal ? lowWeeks(board, s.id, goal, source, today) : 0
    if (low) notes.push(`${s.name}: ${low}주는 최소 학습 빈도(${s.minimumFrequency})보다 적어져요.`)
  }
  if (!data.project.availableMinutes && changes.some((c) => c.after)) notes.push(`요일별 공부 시간을 정하지 않아서, 지금까지 하루에 가장 많이 잡은 ${hours(board.usualLimit)}을 넘지 않게 했어요.`)
  const minutesAfter = totals()
  const daysAfter = new Map<string, number>()
  for (const i of board.items) if (!i.off) daysAfter.set(i.date, (daysAfter.get(i.date) ?? 0) + i.plannedMinutes)
  return {
    kind: 'change', today, ops, label: clip(labels.join(', ') || '바꿀 내용 없음', 200), scope: subjects.length ? 'lasting' : 'once', changes, subjects,
    restDates: { add: [...rest.add].sort(), remove: [...rest.remove].sort() },
    dayLimits: [...limits].filter(([, v]) => v.before !== v.after).map(([date, v]) => ({ date, ...v })).sort((a, b) => a.date.localeCompare(b.date)),
    days: [...new Set([...daysBefore.keys(), ...daysAfter.keys()])].filter((d) => d >= today && (daysBefore.get(d) ?? 0) !== (daysAfter.get(d) ?? 0)).sort()
      .map((date) => ({ date, before: daysBefore.get(date) ?? 0, after: daysAfter.get(date) ?? 0, limit: board.limit(date) })),
    minutes: data.subjects.flatMap((s) => { const [before, after] = [minutesBefore.get(s.id) ?? 0, minutesAfter.get(s.id) ?? 0]; return before === after ? [] : [{ subjectId: s.id, before, after }] }),
    notes: [...new Set(notes)], usualLimit: board.usualLimit,
  }
}

export const isEmpty = (a: Adjustment) => !a.changes.length && !a.subjects.length && !a.restDates.add.length && !a.restDates.remove.length && !a.dayLimits.length

/** 이 변경 때문에 최소 학습 빈도를 새로 못 채우게 된 주의 수. 전부터 모자랐던 주는 세지 않는다. */
function lowWeeks(board: Board, subjectId: string, goal: number, source: ChatData, today: string) {
  const weeks = (list: { date: string }[]) => list.reduce((map, i) => map.set(weekOf(i.date), (map.get(weekOf(i.date)) ?? new Set<string>()).add(i.date)), new Map<string, Set<string>>())
  const before = weeks(source.tasks.filter((t) => t.subjectId === subjectId))
  const after = weeks(board.items.filter((i) => !i.off && i.subjectId === subjectId))
  let low = 0
  for (const [week, days] of before) {
    if (addDays(week, 6) < today) continue
    // 매일 목표에서 쉬는 날은 세지 않는다.
    const target = Math.min(goal, until(week, addDays(week, 6)).filter((d) => !isRest(board.data as unknown as PlanData, d)).length)
    const now = after.get(week)?.size ?? 0
    if (now < target && now < days.size) low++
  }
  return low
}

/** 모자란 주에 짧은 복습을 더한다. */
function fillFrequency(board: Board, s: PlanSubject, notes: string[]) {
  const goal = weeklyGoal(s.minimumFrequency)
  if (!goal) return
  const last = board.deadline(s.id)
  let short = 0
  for (let week = weekOf(board.first); week <= last; week = addDays(week, 7)) {
    const days = board.studyDays([week, board.first].sort()[1]!, [addDays(week, 6), last].sort()[0]!)
    const studied = new Set(board.items.filter((i) => !i.off && i.subjectId === s.id && weekOf(i.date) === week).map((i) => i.date))
    let missing = Math.min(goal - studied.size, days.filter((d) => !studied.has(d)).length)
    for (const date of days.filter((d) => !studied.has(d)).sort((a, b) => board.total(a) - board.total(b) || a.localeCompare(b))) {
      if (missing <= 0) break
      const item = board.add({ ...review(s), date, startTime: '19:00', plannedMinutes: 30, order: date, off: true, why: '최소 학습 빈도를 채워요' })
      if (board.place(item, date, date, date)) missing--
    }
    if (missing > 0) short++
  }
  if (short) notes.push(`${s.name}: ${short}주는 빈 시간이 없어 최소 학습 빈도를 다 채우지 못해요.`)
}
const review = (s: PlanSubject) => ({ subjectId: s.id, materialId: null, sectionId: null, title: clip(`${s.name} 복습`, 300), scope: '앞에서 공부한 범위' })

/** 한 과목이나 자료의 시간을 늘리거나 줄인다. */
function weigh(board: Board, op: Extract<Op, { op: 'weight' }>, labels: string[], notes: string[]) {
  const s = board.subject(op.subjectId)
  const only = board.material(op.materialId ?? null)
  const from = [op.from, board.first].sort()[1]!
  const to = [op.to, board.deadline(s.id)].sort()[0]!
  const name = only ? clip(only.title, 60) : s.name
  labels.push(`${name} 비중 ${Math.abs(op.percent)}% ${op.percent > 0 ? '늘리기' : '줄이기'}`)
  if (from > to) { notes.push(`${s.name}은 시험일이 지났거나 공부할 날이 남아 있지 않아요.`); return }
  const own = (i: Item) => i.subjectId === s.id && (!only || i.materialId === only.id)
  const now = board.items.filter((i) => !i.off && own(i) && !i.base?.done && i.date >= from && i.date <= to).reduce((sum, i) => sum + i.plannedMinutes, 0)

  if (op.percent < 0) {
    const goal = Math.round((now * -op.percent) / 100)
    let cut = 0
    // 복습부터, 그다음 자료의 뒤쪽부터 줄인다.
    for (const i of board.movable(from, to).filter(own).sort((a, b) => Number(Boolean(a.materialId)) - Number(Boolean(b.materialId)) || b.order.localeCompare(a.order))) {
      if (goal - cut < 10) break
      const part = i.plannedMinutes > goal - cut ? split(board, i, i.plannedMinutes - (goal - cut)) : null
      if (part) { i.why = '비중을 줄여요'; cut += part.plannedMinutes; continue }
      if (i.plannedMinutes > (goal - cut) * 1.5) continue
      i.off = true; i.why = '비중을 줄여요'; cut += i.plannedMinutes
    }
    if (!cut) notes.push(`${name}에는 줄일 수 있는 일정이 없어요.`)
    return
  }

  const days = board.studyDays(from, to)
  // 지금 일정이 거의 없으면 비율로는 늘어나지 않으므로 공부하는 날마다 30분을 기준으로 잡는다.
  const goal = Math.min(days.length * 60, Math.max(60, Math.round((Math.max(now, days.length * 30) * op.percent) / 100)))
  const asPlan = { ...board.data, tasks: board.data.tasks.filter((t) => t.date >= board.today || t.done) } as unknown as PlanData
  const materials = (only ? [only] : board.data.materials.filter((m) => m.subjectId === s.id && m.kind !== 'coding'))
  const picked = op.topic ? materials.flatMap((m) => focused(asPlan, m, op.topic!) ?? []) : []
  if (op.topic && picked.length) notes.push(`제목에 "${op.topic}"이 들어 있는 단원을 먼저 넣었어요.`)
  if (op.topic && !picked.length) notes.push(`자료의 목차에서 "${op.topic}"이 들어간 남은 단원을 찾지 못해, 남은 순서대로 넣었어요.`)
  const stocks: { m: PlanMaterial; stock: Stock; unit: number; anywhere: boolean }[] = (picked.length ? picked : materials)
    .map((m) => ({ m, stock: stockOf(asPlan, m, board.today, 120), unit: pace(asPlan, m) ?? fallbackPace(m), anywhere: picked.length > 0 }))
  let added = 0
  const size = Math.min(60, Math.max(30, up5(goal / Math.max(1, days.length))))
  for (let round = 0; round < 2 && added < goal - 10; round++) {
    const load = (d: string) => board.on(d).filter((i) => i.subjectId === s.id).length * 2 + board.total(d) / Math.max(1, board.limit(d))
    let progress = false
    for (const date of [...days].sort((a, b) => load(a) - load(b) || a.localeCompare(b))) {
      if (added >= goal - 10) break
      const done = board.attempt(() => {
        // 자리가 없으면 덜 급한 일정을 다른 날로 옮긴다. 옮길 곳이 없으면 이날은 늘리지 않는다.
        for (let tries = 0; tries < 2 && board.limit(date) - board.total(date) < size; tries++) {
          const other = board.movable(date, date).filter((i) => i.base && !own(i) && (i.subjectId === s.id
            || board.subject(i.subjectId).priority > s.priority || (board.subject(i.subjectId).priority === s.priority && board.deadline(i.subjectId) >= board.deadline(s.id))))
            .sort((a, b) => board.subject(b.subjectId).priority - board.subject(a.subjectId).priority || Number(Boolean(a.materialId)) - Number(Boolean(b.materialId)) || b.plannedMinutes - a.plannedMinutes)[0]
          if (!other) return false
          other.off = true
          other.why = `${name}에 시간을 더 주려고 옮겨요`
          // 옮긴 날로 다시 돌아오지 않게 다음 날부터 찾고, 없으면 앞쪽에서 찾는다.
          const last = board.deadline(other.subjectId)
          if (!board.place(other, addDays(date, 1), last, addDays(date, 1)) && !(addDays(date, -1) >= board.first && board.place(other, board.first, addDays(date, -1), addDays(date, -1)))) return false
        }
        const room = board.limit(date) - board.total(date)
        for (const { m, stock, unit, anywhere } of stocks) {
          // 이미 잡힌 같은 자료의 뒤에만 이어 넣어야 순서가 지켜진다.
          const last = board.items.filter((i) => !i.off && i.materialId === m.id && !i.base?.done).map((i) => i.date).sort().at(-1) ?? ''
          if (!anywhere && last >= date) continue
          const piece = stock.next(size, Math.min(room, 120), unit)
          if (!piece) continue
          const item = board.add({ subjectId: s.id, materialId: m.id, sectionId: piece.sectionId ?? null, title: clip(m.title, 300), scope: piece.scope, date, startTime: '19:00', plannedMinutes: piece.minutes, order: `${date} 99`, off: true, why: `${name}의 비중을 늘려요` })
          const order = item.materialId
          item.materialId = null
          const ok = board.place(item, date, date, date)
          item.materialId = order
          if (!ok) return false
          piece.take()
          added += piece.minutes
          return true
        }
        const minutes = fiveDown(Math.min(size, room))
        if (minutes < SHORTEST) return false
        const item = board.add({ ...review(s), date, startTime: '19:00', plannedMinutes: minutes, order: `${date} 99`, off: true, why: `${name}의 비중을 늘려요` })
        if (!board.place(item, date, date, date)) return false
        added += minutes
        return true
      })
      progress ||= done
    }
    if (!progress) break
  }
  if (added < goal - 10) notes.push(added
    ? `${name}을 ${hours(goal)} 늘리려 했지만 빈 시간이 모자라 ${hours(added)}만 늘렸어요.`
    : `${name}을 늘릴 빈 시간이 없어요. 하루 공부 시간을 늘리거나 다른 과목을 줄여야 해요.`)
}

// ───────── 미리보기를 보여 주기 전의 검사 ─────────

/** 만든 결과를 처음부터 다시 검사한다. 저장할 때 DB가 하는 검사와 같다. 문제가 없으면 null */
export function checkAdjustment(source: ChatData, a: Adjustment): string | null {
  const byId = new Map(source.tasks.map((t) => [t.id, t]))
  const exam = new Map(source.subjects.map((s) => [s.id, s.examDate]))
  for (const c of a.subjects) if (c.field === 'examDate') exam.set(c.subjectId, c.after as string | null)
  const restDates = [...source.settings.restDates.filter((d) => !a.restDates.remove.includes(d)), ...a.restDates.add]
  const limits: Record<string, number> = { ...source.project.dayLimits }
  for (const l of a.dayLimits) if (l.after === null) delete limits[l.date]; else limits[l.date] = l.after
  const limitOf = (d: string) => limits[d] ?? source.project.availableMinutes?.[weekday(d)] ?? a.usualLimit
  const archived = new Set(source.subjects.filter((s) => s.archivedAt).map((s) => s.id))
  const now = new Map(source.tasks.filter((t) => t.done || !archived.has(t.subjectId)).map((t) => [t.id, { date: t.date, startTime: t.startTime, plannedMinutes: t.plannedMinutes }]))
  for (const c of a.changes) {
    const t = byId.get(c.taskId)
    if (c.before ? !t || t.done || t.locked || t.recorded || t.studiedSeconds || t.loggedSeconds : t) return 'guarded'
    if (archived.has(c.subjectId)) return 'subject'
    if (c.materialId && source.materials.find((m) => m.id === c.materialId)?.subjectId !== c.subjectId) return 'material'
    if (c.sectionId && !source.materials.find((m) => m.id === c.materialId)!.sections.some((s) => s.id === c.sectionId)) return 'material'
    if (c.after) now.set(c.taskId, c.after); else now.delete(c.taskId)
  }
  const sum = (d: string, list: Iterable<{ date: string; plannedMinutes: number }>) => [...list].filter((t) => t.date === d).reduce((n, t) => n + t.plannedMinutes, 0)
  for (const c of a.changes) {
    if (!c.after) continue
    const { date, startTime, plannedMinutes } = c.after
    const day = exam.get(c.subjectId)
    if (date < a.today || date < source.project.startDate || date > source.project.endDate || (day && date > day)) return 'range'
    if (restDates.includes(date) || source.settings.restWeekdays.includes(weekday(date))) return 'rest'
    const [from, to] = [toMinutes(startTime), toMinutes(startTime) + plannedMinutes]
    if (to >= 1440 || plannedMinutes < 1) return 'overlap'
    const stays = c.before?.date === date && c.before.startTime === startTime && plannedMinutes <= c.before.plannedMinutes
    if (!stays && ([...now].some(([id, t]) => id !== c.taskId && t.date === date && toMinutes(t.startTime) < to && from < toMinutes(t.startTime) + t.plannedMinutes)
      || source.events.some((e) => e.date === date && toMinutes(e.startTime) < to && from < toMinutes(e.endTime)))) return 'overlap'
    if (sum(date, now.values()) > Math.max(limitOf(date), sum(date, source.tasks.filter((t) => t.done || !archived.has(t.subjectId))))) return 'capacity'
  }
  return null
}

// ───────── 지금 속도로 목표까지 ─────────

export interface Forecast {
  subjectId: string
  /** 시험 전날, 시험이 없으면 프로젝트의 마지막 날 */
  until: string
  basis: 'exam' | 'project'
  left: string
  neededMinutes: number
  /** 걸리는 시간을 실제 기록이나 영상 길이로 쟀는가 */
  measured: boolean
  /** 프로젝트 안에 잡힌 시간 */
  plannedMinutes: number
  /** 최근 4주의 공부하는 날 하루 평균. 기록이 적으면 null */
  dailyMinutes: number | null
  /** 지금 속도로 그날까지 공부할 시간. 판단할 수 없으면 null */
  expectedMinutes: number | null
  verdict: 'enough' | 'short' | 'unknown' | 'passed'
}

/** 기록으로 계산만 한다. 점수나 합격은 말하지 않는다. */
export function forecast(data: ChatData, today: string): Forecast[] {
  const plan = data as unknown as PlanData
  const since = [addDays(today, -28), ...data.tasks.filter((t) => t.studiedSeconds + t.loggedSeconds > 0).map((t) => t.doneOn ?? t.date).sort().slice(0, 1)].sort().at(-1)!
  const past = until(since, addDays(today, -1)).filter((d) => !isRest(plan, d)).length
  return open(plan).map((s) => {
    const last = s.examDate ? addDays(s.examDate, -1) : data.project.endDate
    const mine = data.tasks.filter((t) => t.subjectId === s.id)
    const amounts = data.materials.filter((m) => m.subjectId === s.id).flatMap((m) => {
      // 잡아 둔 일정도 아직 하지 않은 공부라 남은 분량에 넣는다.
      const stock = stockOf({ ...plan, tasks: plan.tasks.filter((t) => t.done) }, m, today, 120)
      const known = pace(plan, m)
      const need = stock.need(known ?? fallbackPace(m))
      return need ? [{ text: `${clip(m.title, 60)} ${stock.left()}`, need, measured: known !== null || (byItem(m) && m.sections.every((x) => x.durationSeconds)) }] : []
    })
    const neededMinutes = Math.round(amounts.reduce((sum, a) => sum + a.need, 0))
    const recent = mine.filter((t) => { const d = t.doneOn ?? t.date; return d >= since && d < today && t.studiedSeconds + t.loggedSeconds > 0 })
    const studied = recent.reduce((sum, t) => sum + (t.studiedSeconds + t.loggedSeconds) / 60, 0)
    const enoughRecords = new Set(recent.map((t) => t.doneOn ?? t.date)).size >= 3 && past >= 3
    const dailyMinutes = enoughRecords ? Math.round(studied / past) : null
    const days = until(today, last).filter((d) => !isRest(plan, d)).length
    const expectedMinutes = dailyMinutes === null ? null : Math.round((studied / past) * days)
    return {
      subjectId: s.id, until: last, basis: s.examDate ? 'exam' : 'project', left: amounts.map((a) => a.text).join(', '), neededMinutes, measured: amounts.every((a) => a.measured),
      plannedMinutes: mine.filter((t) => !t.done && t.date >= today && t.date <= last).reduce((sum, t) => sum + t.plannedMinutes, 0), dailyMinutes, expectedMinutes,
      verdict: last < today ? 'passed' : !amounts.length || expectedMinutes === null ? 'unknown' : expectedMinutes >= neededMinutes ? 'enough' : 'short',
    }
  })
}
