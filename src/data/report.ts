import { addDays, addMonths, dateParts, dateRange, daysBetween, shortDate, toMinutes, weekStart, weekdayName, weekdayOf } from '@/lib/date'
import type { ArchivePeriod, DeletionScope, KeptRecord, Material, PlanMove, Report, ReportPeriod, StudyTask, Subject, TimePair } from './types'
import { studiedDays, weekOf } from './frequency'
import { splitReportSession, type ReportSession } from './reportSessions'

const localDate = (at: string) => new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at))
const monthStart = (date: string) => `${date.slice(0, 8)}01`

/** date가 들어 있는 일, 주(월요일~일요일), 달 */
export function periodOf(range: Exclude<ReportPeriod['range'], 'custom'>, date: string): ReportPeriod {
  if (range === 'day') return { range, from: date, to: date }
  if (range === 'week') return { range, from: weekStart(date), to: addDays(weekStart(date), 6) }
  return { range, from: monthStart(date), to: addDays(addMonths(monthStart(date), 1), -1) }
}
/** 이전(-1)이나 다음(1) 기간. 직접 고른 기간은 같은 길이만큼 옮긴다. */
export function shiftPeriod({ range, from, to }: ReportPeriod, step: 1 | -1): ReportPeriod {
  if (range === 'custom') {
    const days = (daysBetween(from, to) + 1) * step
    return { range, from: addDays(from, days), to: addDays(to, days) }
  }
  return periodOf(range, step === 1 ? addDays(to, 1) : addDays(from, -1))
}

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

interface ReportSource {
  period: ReportPeriod
  today: string
  tasks: StudyTask[]
  subjects: Pick<Subject, 'id' | 'archivedAt' | 'minimumFrequency'>[]
  project: { id: string; status: 'active' | 'completed' }
  isRest: (date: string) => boolean
  sessions?: ReportSession[]
  kept?: KeptRecord[]
  archivePeriods?: ArchivePeriod[]
  /** 자동 재조정이 옮긴 기록. 되돌린 것은 넣지 않는다. */
  moves?: PlanMove[]
}

/**
 * 저장소에서 읽은 일정과 공부 시간을 기간별로 집계한다. 지운 일정(kept)은 공부한 시간에만 더한다.
 * 공부한 시간과 끝낸 일정은 모두 세고, 보관한 날부터 다시 활성화하기 전날까지의 미완료 일정만 계획에서 뺀다.
 * 자동 재조정으로 옮긴 일정은 원래 날짜에도 끝내지 못한 계획으로 남는다. 한 기간 안에서는 한 번만 센다.
 */
export function buildReport({ period, today, tasks, subjects, project, isRest, sessions = [], kept = [], archivePeriods = [], moves = [] }: ReportSource): Report {
  const { range, from, to } = period
  const own = new Set(subjects.map((s) => s.id))
  const archives = archivePeriods.flatMap((p) => {
    if (p.projectId ? p.projectId !== project.id : !own.has(p.subjectId ?? '')) return []
    const start = localDate(p.startedAt ?? p.recordedAt)
    const end = p.endedAt ? addDays(localDate(p.endedAt), -1) : null
    return end !== null && end < start ? [] : [{ subjectId: p.subjectId, from: start, to: end, startKnown: p.startedAt !== null }]
  })
  const overlaps = (a: (typeof archives)[number], first: string, last: string) => a.from <= last && (a.to === null || a.to >= first)
  const archivedIn = (subjectId: string, first: string, last = first) =>
    archives.some((a) => (a.subjectId === null || a.subjectId === subjectId) && overlaps(a, first, last))

  // 공부한 시간. 타이머는 실제 시각, 구간 없이 합계만 남은 시간은 일정 날짜, 직접 적은 시간은 끝낸 날의 공부다.
  const records = [...tasks, ...kept]
  const subjectOf = new Map(records.map((t) => [t.id, t.subjectId]))
  const recorded = new Map<string, number>()
  const keptSessions = kept.flatMap((k) => k.sessions.filter((s) => s.kind === 'study').map((s) => ({ ...s, taskId: k.id })))
  const studied = [...sessions, ...keptSessions].flatMap(splitReportSession).map((entry) => {
    recorded.set(entry.taskId, (recorded.get(entry.taskId) ?? 0) + entry.seconds)
    return { subjectId: subjectOf.get(entry.taskId), date: entry.date, minute: entry.startMinute, seconds: entry.seconds }
  })
  for (const t of records) {
    const minute = toMinutes(t.startTime)
    const rest = t.studiedSeconds - (recorded.get(t.id) ?? 0)
    if (rest > 0) studied.push({ subjectId: t.subjectId, date: t.date, minute, seconds: rest })
    if (t.loggedSeconds > 0 && t.doneOn) studied.push({ subjectId: t.subjectId, date: t.doneOn, minute, seconds: t.loggedSeconds })
  }

  // 계획. 지금 날짜의 일정이 앞에 있어 같은 기간에 옮기기 전 자리도 있으면 지금 일정으로 센다.
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const slot = (t: StudyTask) => ({ id: t.id, subjectId: t.subjectId, date: t.date, startTime: t.startTime, plannedMinutes: t.plannedMinutes, done: t.done })
  const plans = [
    ...tasks.map(slot),
    ...moves.flatMap((m) => { const t = byId.get(m.id); return t ? [{ ...slot(t), date: m.date, startTime: m.time, plannedMinutes: m.minutes ?? t.plannedMinutes, done: false }] : [] }),
  ].filter((p) => p.done || !archivedIn(p.subjectId, p.date))

  interface Part { subjectId?: string; minutes?: readonly [number, number] }
  const matches = (item: { subjectId?: string; date: string }, minute: number, first: string, last: string, { subjectId, minutes }: Part) =>
    item.date >= first && item.date <= last && (!subjectId || item.subjectId === subjectId) && (!minutes || (minute >= minutes[0] && minute < minutes[1]))
  const planIn = (first: string, last: string, part: Part = {}) => {
    const found = new Map<string, (typeof plans)[number]>()
    for (const p of plans) if (!found.has(p.id) && matches(p, toMinutes(p.startTime), first, last, part)) found.set(p.id, p)
    return [...found.values()]
  }
  const total = (first: string, last = first, part: Part = {}): TimePair => ({
    plannedMinutes: planIn(first, last, part).reduce((sum, p) => sum + p.plannedMinutes, 0),
    studiedMinutes: Math.floor(studied.reduce((sum, s) => (matches(s, s.minute, first, last, part) ? sum + s.seconds : sum), 0) / 60),
  })

  const isNow = from <= today && to >= today
  const until = to < today ? to : today
  const days = daysBetween(from, to) + 1
  const step = days === 1 ? 'part' : days <= 31 ? 'day' : days <= 182 ? 'week' : 'month'
  const parts = [['오전', 0, 720], ['오후', 720, 1080], ['저녁', 1080, 1440]] as const
  const buckets: Report['buckets'] = step === 'part'
    ? parts.map(([label, a, b]) => ({ label, name: label, isNow: false, ...total(from, to, { minutes: [a, b] }) }))
    : split(from, to, step).map(([a, b]) => {
        const { month, day } = dateParts(a)
        const year = from.slice(0, 4) !== to.slice(0, 4) ? `${a.slice(2, 4)}년 ` : ''
        const [label, name] = step === 'month' ? [`${year}${month}월`, `${a.slice(0, 4)}년 ${month}월`]
          : step === 'week' ? [`${month}/${day}`, `${shortDate(a)}~${shortDate(b)}`]
            : range === 'week' ? [weekdayName(weekdayOf(a)), `${weekdayName(weekdayOf(a))}요일`]
              : range === 'month' ? [String(day), `${day}일`] : [`${month}/${day}`, shortDate(a)]
        return { label, name, isNow: a <= today && b >= today, ...total(a, b) }
      })

  // 아직 진행 중이면 앞 기간의 같은 시점까지, 끝났으면 앞 기간 전체와 비교한다.
  const before = shiftPeriod(period, -1)
  const sameDay = addDays(before.from, daysBetween(from, until))
  const previousTo = to > today && sameDay < before.to ? sameDay : before.to

  const perDay = new Map<string, number>()
  for (const s of studied) perDay.set(s.date, (perDay.get(s.date) ?? 0) + s.seconds)
  let streakDays = 0
  for (let d = until; daysBetween(d, until) <= 400; d = addDays(d, -1)) {
    if ((perDay.get(d) ?? 0) >= 60) streakDays++
    else if (!isRest(d) && d !== today) break
  }

  const plan = planIn(from, until)
  const dates = studiedDays(tasks, sessions, kept)
  const mondays = dateRange(from, until).filter((d) => weekdayOf(d) === 1 && addDays(d, 6) <= to && addDays(d, 6) < today)
  const frequency = subjects.map((s): Report['frequency'][number] => {
    const studiedOn = dates.get(s.id)
    /** 지난 주는 그 주에 보관한 날이 없을 때, 이번 주는 지금 공부하는 과목일 때만 목표와 비교한다. */
    const judge = (date: string) => {
      const first = weekStart(date)
      const last = addDays(first, 6)
      const open = last >= today ? !s.archivedAt && project.status === 'active' : !archivedIn(s.id, first, last)
      return weekOf(open ? s : { ...s, minimumFrequency: '' }, studiedOn, date, isRest)
    }
    const weeks = mondays.map(judge).flatMap((w) => (w.target ? [w.count >= w.target] : []))
    return {
      subjectId: s.id,
      studiedDays: [...(studiedOn ?? [])].filter((d) => d >= from && d <= until).length,
      week: range === 'day' || range === 'week' ? judge(from) : null,
      weeks: { total: weeks.length, met: weeks.filter(Boolean).length },
    }
  })

  return {
    ...period, until, isNow, step, buckets, streakDays, frequency,
    bySubject: subjects.map((s) => ({ subjectId: s.id, ...total(from, until, { subjectId: s.id }) })),
    soFar: { ...total(from, until), taskCount: plan.length, doneCount: plan.filter((p) => p.done).length },
    previousStudiedMinutes: total(before.from, previousTo).studiedMinutes,
    recentDays: dateRange(addDays(until, -13), until).map((date) => ({ date, rest: isRest(date), ...total(date) })),
    archives: archives.filter((a) => overlaps(a, from, until)),
  }
}

/** 기간을 하루, 월요일에 시작하는 주, 달로 나눈다. 양 끝은 기간 안에서 자른다. */
function split(from: string, to: string, step: 'day' | 'week' | 'month') {
  const pieces: [string, string][] = []
  for (let start = from; start <= to;) {
    const end = step === 'day' ? start : periodOf(step, start).to
    pieces.push([start, end < to ? end : to])
    start = addDays(end, 1)
  }
  return pieces
}
