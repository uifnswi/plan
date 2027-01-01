import { addDays, dateRange, weekStart } from '@/lib/date'
import type { KeptRecord, StudyTask, Subject, WeeklyFrequency } from './types'
import { splitReportSession, type ReportSession } from './reportSessions'

/** 과목마다 공부한 날. 공부한 시간이 있거나 일정을 끝낸 날이고, 하루에 여러 번 해도 한 번이다. */
export function studiedDays(tasks: StudyTask[], sessions: ReportSession[], kept: KeptRecord[]) {
  const days = new Map<string, Set<string>>()
  const add = (subjectId: string, date: string) => days.set(subjectId, (days.get(subjectId) ?? new Set()).add(date))
  const all = [...tasks, ...kept]
  const subjectOf = new Map(all.map((t) => [t.id, t.subjectId]))
  const timed = new Map<string, { seconds: number; sessions: number }>()
  const keptSessions = kept.flatMap((k) => k.sessions.filter((s) => s.kind === 'study').map((s) => ({ ...s, taskId: k.id })))
  for (const session of [...sessions, ...keptSessions]) {
    const sum = timed.get(session.taskId) ?? { seconds: 0, sessions: 0 }
    sum.sessions++
    for (const entry of splitReportSession(session)) {
      sum.seconds += entry.seconds
      const subjectId = subjectOf.get(entry.taskId)
      if (subjectId) add(subjectId, entry.date)
    }
    timed.set(session.taskId, sum)
  }
  for (const t of all) {
    const { seconds, sessions: count } = timed.get(t.id) ?? { seconds: 0, sessions: 0 }
    // 구간 없이 합계만 남은 시간은 일정 날짜의 공부다. 구간마다 1초까지는 반올림 차이라 세지 않는다.
    if (t.studiedSeconds - seconds > count) add(t.subjectId, t.date)
    if (t.loggedSeconds > 0 && t.doneOn) add(t.subjectId, t.doneOn)
  }
  for (const t of tasks) if (t.done && t.doneOn) add(t.subjectId, t.doneOn)
  return days
}

/** '매일'은 7, '주 3회'는 3. 정하지 않았거나 읽을 수 없으면 null */
export function weeklyGoal(text: string) {
  if (text.trim() === '매일') return 7
  const count = Number(/^주\s*([1-7])\s*회$/.exec(text.trim())?.[1])
  return count || null
}

/** date가 들어 있는 월요일~일요일을 목표와 비교한다. 매일 공부하기에서는 쉬는 날을 목표와 횟수에서 모두 뺀다. */
export function weekOf({ id, minimumFrequency }: Pick<Subject, 'id' | 'minimumFrequency'>, studied: ReadonlySet<string> | undefined, date: string, isRest: (date: string) => boolean): WeeklyFrequency {
  const from = weekStart(date)
  const days = dateRange(from, addDays(from, 6)).map((d) => ({ date: d, studied: studied?.has(d) ?? false, rest: isRest(d) }))
  const goal = weeklyGoal(minimumFrequency)
  const daily = goal === 7
  const counted = daily ? days.filter((d) => !d.rest) : days
  return { subjectId: id, daily, target: daily ? counted.length : goal, count: counted.filter((d) => d.studied).length, days }
}
