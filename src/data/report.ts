import { addDays, dateParts, dateRange, daysBetween, toMinutes, weekStart, weekdayName, weekdayOf } from '@/lib/date'
import type { Report, ReportRange, StudyTask, Subject, TimePair } from './types'

/** 계획과 타이머 시간은 일정 날짜에, 직접 적은 시간은 실제로 공부한 날에 센다. */
const sum = (tasks: StudyTask[], from: string, to = from): TimePair => {
  const within = (date: string | null) => date !== null && date >= from && date <= to
  let planned = 0
  let seconds = 0
  for (const t of tasks) {
    if (within(t.date)) { planned += t.plannedMinutes; seconds += t.studiedSeconds }
    if (within(t.doneOn)) seconds += t.loggedSeconds
  }
  return { plannedMinutes: planned, studiedMinutes: Math.floor(seconds / 60) }
}

/** 저장소에서 읽은 일정과 공부 시간을 기간별로 집계한다. */
export function buildReport(range: ReportRange, today: string, tasks: StudyTask[], subjects: Subject[], isRest: (date: string) => boolean): Report {
  const monthStart = `${today.slice(0, 8)}01`
  const from = range === 'day' ? today : range === 'week' ? weekStart(today) : monthStart
  const to = range === 'day' ? today : range === 'week' ? addDays(from, 6) : addDays(`${addDays(monthStart, 31).slice(0, 8)}01`, -1)

  const parts = [['오전', 0, 720], ['오후', 720, 1080], ['저녁', 1080, 1440]] as const
  const buckets = range === 'day'
    ? parts.map(([label, a, b]) => ({ label, isNow: false, ...sum(tasks.filter((t) => toMinutes(t.startTime) >= a && toMinutes(t.startTime) < b), today) }))
    : dateRange(from, to).map((d) => ({
        label: range === 'week' ? weekdayName(weekdayOf(d)) : String(dateParts(d).day),
        isNow: d === today,
        ...sum(tasks, d),
      }))

  const past = tasks.filter((t) => t.date >= from && t.date <= today)
  const elapsed = daysBetween(from, today)
  const previousFrom = range === 'day' ? addDays(today, -1) : range === 'week' ? addDays(from, -7) : `${addDays(monthStart, -1).slice(0, 8)}01`

  let streakDays = 0
  for (let d = today; ; d = addDays(d, -1)) {
    if (sum(tasks, d).studiedMinutes > 0) streakDays++
    else if (!isRest(d) && d !== today) break
    if (daysBetween(d, today) > 400) break
  }

  return {
    from, to, buckets,
    bySubject: subjects.map((s) => ({ subjectId: s.id, ...sum(tasks.filter((t) => t.subjectId === s.id), from, today) })),
    soFar: { ...sum(tasks, from, today), taskCount: past.length, doneCount: past.filter((t) => t.done).length },
    previousStudiedMinutes: sum(tasks, previousFrom, addDays(previousFrom, elapsed)).studiedMinutes,
    streakDays,
    recentDays: dateRange(addDays(today, -13), today).map((date) => ({ date, rest: isRest(date), ...sum(tasks, date) })),
  }
}
