import { useStudiedSeconds, useTimer } from '@/features/timer/TimerProvider'
import { ShapeGlyph } from '@/components/SubjectShape'
import type { StudyTask, Subject } from '@/data/types'
import { pile } from '@/lib/shapes'

const W = 320
const H = 330
const tilt = [-9, 7, 4, -12, 10, -5, 14]

/** 오늘 일정을 도형으로 쌓은 그림. 크기는 계획 시간, 채움은 공부한 시간이다. 다른 날 일정을 오늘 끝내면 그 조각도 쌓인다. */
export function DayPile({ tasks: planned, extra, subjectOf }: { tasks: StudyTask[]; extra: StudyTask[]; subjectOf: (id: string) => Subject }) {
  const { task: active } = useTimer()
  const live = useStudiedSeconds(active)
  const tasks = [...planned, ...extra]
  const places = pile(tasks.map((t) => t.plannedMinutes), W, H * 0.92)
  const done = planned.filter((t) => t.done).length
  return (
    <svg viewBox={`0 0 ${W} ${H * 0.92}`} role="img" aria-label={`오늘 일정 ${planned.length}개 중 ${done}개 완료${extra.length ? `, 다른 날 일정 ${extra.length}개 완료` : ''}`} className="block w-full overflow-visible">
      {tasks.map((t, i) => {
        const c = places[i]!
        const s = subjectOf(t.subjectId)
        const seconds = t.id === active?.id ? live : t.studiedSeconds + t.loggedSeconds
        return (
          <g key={t.id} className="piece-drop" style={{ animationDelay: `${i * 80}ms` }}>
            <g transform={`translate(${c.x} ${c.y}) rotate(${tilt[i % tilt.length]}) scale(${c.r / 100})`}>
              <ShapeGlyph shape={s.shape} color={s.color} fill={seconds / (t.plannedMinutes * 60)} done={t.done} stroke={1.75} />
            </g>
          </g>
        )
      })}
    </svg>
  )
}
