import { addDays, addMinutes, toMinutes } from '@/lib/date'
import type { PlanChange, StudyTask, Subject } from '../types'

interface Context {
  today: string
  tasks: StudyTask[]
  subjects: Subject[]
  isRest: (date: string) => boolean
}
interface Example { request: string; build: (c: Context) => { summary: string; changes: PlanChange[] } }

const slot = ({ date, startTime, plannedMinutes }: StudyTask) => ({ date, startTime, plannedMinutes })
const endOf = (t: { startTime: string; plannedMinutes: number }) => toMinutes(t.startTime) + t.plannedMinutes

/** 저녁 시간이 비어 있는 가까운 날부터 채운다. */
function eveningFinder({ tasks, isRest }: Context, from: string) {
  const busyUntil = new Map<string, number>()
  return (minutes: number) => {
    for (let date = from; ; date = addDays(date, 1)) {
      if (isRest(date)) continue
      const end = busyUntil.get(date) ?? Math.max(19 * 60 - 10, ...tasks.filter((t) => t.date === date).map(endOf))
      const start = end + 10
      if (start + minutes > 22 * 60 + 30) continue
      busyUntil.set(date, start + minutes)
      return { date, startTime: addMinutes('00:00', start), plannedMinutes: minutes }
    }
  }
}

const move = (t: StudyTask, after: PlanChange['after']): PlanChange =>
  ({ id: t.id, taskId: t.id, subjectId: t.subjectId, title: t.title, scope: t.scope, before: slot(t), after })

/** AI가 아니라 정해진 규칙이다. 비교와 승인 흐름을 보여 주는 데만 쓴다. */
export const examples: Example[] = [
  {
    request: '내일은 3시간만 할 수 있어',
    build: (c) => {
      const tomorrow = addDays(c.today, 1)
      const priority = (t: StudyTask) => c.subjects.find((s) => s.id === t.subjectId)?.priority ?? 3
      const list = c.tasks.filter((t) => t.date === tomorrow && !t.done).sort((a, b) => priority(a) - priority(b))
      const find = eveningFinder(c, addDays(tomorrow, 1))
      let left = 180
      const changes: PlanChange[] = []
      for (const t of list) {
        if (t.plannedMinutes <= left) left -= t.plannedMinutes
        else changes.push(move(t, find(t.plannedMinutes)))
      }
      return { summary: '우선순위가 높은 공부를 3시간 안에서 남기고, 나머지는 가까운 날 저녁으로 옮겼어요.', changes }
    },
  },
  {
    request: '밀린 컴활을 따라잡고 싶어',
    build: (c) => {
      const find = eveningFinder(c, addDays(c.today, 1))
      const changes = [1, 2, 3, 4].map((n): PlanChange => ({
        id: `catch-up-${n}`, subjectId: 'computer', title: '컴활 보충', scope: '실기 문제집 10쪽', before: null, after: find(40),
      }))
      return { summary: '앞으로 나흘 동안 저녁에 40분씩 컴활을 더 넣었어요.', changes }
    },
  },
  {
    request: '오늘 남은 공부를 미뤄 줘',
    build: (c) => {
      const find = eveningFinder(c, addDays(c.today, 1))
      const changes = c.tasks.filter((t) => t.date === c.today && !t.done && t.studiedSeconds === 0).map((t) => move(t, find(t.plannedMinutes)))
      return { summary: '아직 시작하지 않은 공부만 내일부터 비어 있는 저녁으로 옮겼어요.', changes }
    },
  },
]
