import { addDays, dateParts, dateRange, daysBetween, toMinutes, weekStart, weekdayName, weekdayOf } from '@/lib/date'
import type { DeletionScope, KeptRecord, Material, Report, ReportRange, StudyTask, Subject, TimePair } from './types'
import { splitReportSession, type ReportSession, type ReportTimeEntry } from './reportSessions'

/** 계획과 타이머 시간은 일정 날짜에, 직접 적은 시간은 실제로 공부한 날에 센다. */
const sum = (tasks: StudyTask[], from: string, to = from) => {
  const within = (date: string | null) => date !== null && date >= from && date <= to
  let planned = 0
  let seconds = 0
  for (const t of tasks) {
    if (within(t.date)) { planned += t.plannedMinutes; seconds += t.studiedSeconds }
    if (within(t.doneOn)) seconds += t.loggedSeconds
  }
  return { plannedMinutes: planned, studiedSeconds: seconds }
}

const localDate = (at: string) => new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at))

/** 영구 삭제로 사라지는 것을 센다. subjectId가 있으면 그 과목의 것만 센다. */
export function deletionScope(all: { subjects: Pick<Subject, 'id'>[]; tasks: StudyTask[]; materials: Material[]; kept: KeptRecord[]; problems: number }, subjectId?: string): DeletionScope {
  const own = <T extends { subjectId: string }>(list: T[]) => (subjectId ? list.filter((x) => x.subjectId === subjectId) : list)
  const materials = own(all.materials)
  return {
    subjects: subjectId ? 1 : all.subjects.length,
    tasks: own(all.tasks).length,
    studiedSeconds: [...own(all.tasks), ...own(all.kept)].reduce((sum, t) => sum + t.studiedSeconds + t.loggedSeconds, 0),
    materials: materials.length,
    files: materials.filter((m) => m.content?.type === 'file').length,
    problems: subjectId ? 0 : all.problems,
  }
}

/**
 * 저장소에서 읽은 일정과 공부 시간을 기간별로 집계한다. 지운 일정(kept)은 공부한 시간에만 더한다.
 * 보관한 과목은 공부한 시간을 모두 세고, 보관한 날부터 남아 있던 일정은 계획에서 뺀다.
 */
export function buildReport(range: ReportRange, today: string, tasks: StudyTask[], subjects: Pick<Subject, 'id' | 'archivedAt'>[], isRest: (date: string) => boolean, sessions: ReportSession[] = [], kept: KeptRecord[] = []): Report {
  const keptSessions = kept.flatMap((k) => k.sessions.filter((s) => s.kind === 'study').map((s) => ({ ...s, taskId: k.id })))
  const entries = [...sessions, ...keptSessions].flatMap(splitReportSession)
  const recorded = new Map<string, number>()
  for (const entry of entries) recorded.set(entry.taskId, (recorded.get(entry.taskId) ?? 0) + entry.seconds)
  const archivedOn = new Map(subjects.flatMap((s) => (s.archivedAt ? [[s.id, localDate(s.archivedAt)] as const] : [])))
  const dropped = (t: StudyTask) => !t.done && t.date >= (archivedOn.get(t.subjectId) ?? '9999-12-31')
  const legacy = [...tasks.map((t) => (dropped(t) ? { ...t, plannedMinutes: 0 } : t)), ...kept.map((k): StudyTask => ({ ...k, plannedMinutes: 0 }))].map((task) => ({ ...task, studiedSeconds: Math.max(0, task.studiedSeconds - (recorded.get(task.id) ?? 0)) }))
  const total = (list: StudyTask[], from: string, to = from): TimePair => {
    const value = sum(list, from, to)
    const plannedIds = list === legacy ? undefined : new Set(list.map((task) => task.id))
    const sessionSeconds = entries.reduce((seconds, entry) => (
      entry.date >= from && entry.date <= to && (!plannedIds || plannedIds.has(entry.taskId)) ? seconds + entry.seconds : seconds
    ), 0)
    return { plannedMinutes: value.plannedMinutes, studiedMinutes: Math.floor((value.studiedSeconds + sessionSeconds) / 60) }
  }
  const chartBucket = (a: number, b: number) => {
    const planned = legacy.filter((task) => toMinutes(task.startTime) >= a && toMinutes(task.startTime) < b)
    const actual: ReportTimeEntry[] = entries.filter((entry) => entry.date === today && entry.startMinute >= a && entry.startMinute < b)
    const value = sum(planned, today)
    return {
      plannedMinutes: value.plannedMinutes,
      studiedMinutes: Math.floor((value.studiedSeconds + actual.reduce((n, entry) => n + entry.seconds, 0)) / 60),
    }
  }
  const monthStart = `${today.slice(0, 8)}01`
  const from = range === 'day' ? today : range === 'week' ? weekStart(today) : monthStart
  const to = range === 'day' ? today : range === 'week' ? addDays(from, 6) : addDays(`${addDays(monthStart, 31).slice(0, 8)}01`, -1)

  const parts = [['오전', 0, 720], ['오후', 720, 1080], ['저녁', 1080, 1440]] as const
  const buckets = range === 'day'
    ? parts.map(([label, a, b]) => ({ label, isNow: false, ...chartBucket(a, b) }))
    : dateRange(from, to).map((d) => ({
        label: range === 'week' ? weekdayName(weekdayOf(d)) : String(dateParts(d).day),
        isNow: d === today,
        ...total(legacy, d),
      }))

  const past = tasks.filter((t) => t.date >= from && t.date <= today && !dropped(t))
  const elapsed = daysBetween(from, today)
  const previousFrom = range === 'day' ? addDays(today, -1) : range === 'week' ? addDays(from, -7) : `${addDays(monthStart, -1).slice(0, 8)}01`

  let streakDays = 0
  for (let d = today; ; d = addDays(d, -1)) {
    if (total(legacy, d).studiedMinutes > 0) streakDays++
    else if (!isRest(d) && d !== today) break
    if (daysBetween(d, today) > 400) break
  }

  return {
    from, to, buckets,
    bySubject: subjects.map((s) => ({ subjectId: s.id, ...total(legacy.filter((t) => t.subjectId === s.id), from, today) })),
    soFar: { ...total(legacy, from, today), taskCount: past.length, doneCount: past.filter((t) => t.done).length },
    previousStudiedMinutes: total(legacy, previousFrom, addDays(previousFrom, elapsed)).studiedMinutes,
    streakDays,
    recentDays: dateRange(addDays(today, -13), today).map((date) => ({ date, rest: isRest(date), ...total(legacy, date) })),
  }
}
