import { BookOpen, Play } from 'lucide-react'
import { useState } from 'react'
import { readerPath } from '@/app/routes'
import { Button, ButtonLink } from '@/components/Button'
import { SubjectShape } from '@/components/SubjectShape'
import { useTaskMaterials } from '@/data/hooks'
import type { Material, StudyTask, Subject } from '@/data/types'
import { canRead } from '@/features/library/content'
import { useStudiedSeconds, useTimer } from '@/features/timer/TimerProvider'
import { colorVar } from '@/lib/colors'
import { duration } from '@/lib/date'
import { StudyLog } from './StudyLog'

export function TaskList({ tasks, subjectOf }: { tasks: StudyTask[]; subjectOf: (id: string) => Subject }) {
  const materials = useTaskMaterials(tasks.some((task) => Boolean(task.materialId)))
  return (
    <ol>
      {tasks.map((t) => <TaskRow key={t.id} task={t} subject={subjectOf(t.subjectId)} material={materials.find((m) => m.id === t.materialId)} />)}
    </ol>
  )
}

function TaskRow({ task, subject, material }: { task: StudyTask; subject: Subject; material?: Material }) {
  const timer = useTimer()
  const seconds = useStudiedSeconds(task)
  const [logging, setLogging] = useState(false)
  const current = timer.task?.id === task.id && !task.done
  const running = current && timer.startedAt !== null
  return (
    <li
      aria-current={current ? 'step' : undefined}
      className="grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line py-3.5 transition-colors aria-[current]:-mx-3 aria-[current]:rounded-2xl aria-[current]:border-transparent aria-[current]:px-3 md:gap-x-4 md:aria-[current]:-mx-5 md:aria-[current]:px-5"
      style={current ? { background: colorVar(subject.color) } : undefined}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={task.done}
        aria-label={`${subject.name} ${task.title} 완료`}
        onClick={() => timer.setDone(task.id, !task.done)}
        className="grid size-11 place-items-center rounded-full transition-transform hover:scale-110 active:scale-95"
      >
        <SubjectShape shape={subject.shape} color={subject.color} fill={0} done={task.done} size={36} />
      </button>
      <div className="min-w-0">
        <p className={`text-item font-semibold tracking-tight ${task.done ? 'text-muted' : ''}`}>{task.title}</p>
        <p className={`text-caption ${current ? 'text-ink' : 'text-muted'}`}>{subject.name}, {task.scope}</p>
      </div>
      <div className="flex items-center gap-2 text-right md:gap-3">
        <div>
          <p className="font-medium">{task.startTime}</p>
          <p className={`text-caption max-[429px]:max-w-19 ${current ? 'text-ink' : 'text-muted'}`}>
            {seconds > 0 ? `${duration(seconds / 60)} / ${duration(task.plannedMinutes)}` : duration(task.plannedMinutes)}
          </p>
          {task.done && seconds === 0 && <button type="button" onClick={() => setLogging(true)} aria-label={`${task.title} 공부한 시간 적기`} className="py-1 text-caption underline underline-offset-4">시간 적기</button>}
        </div>
        {material && canRead(material) && (
          <ButtonLink to={readerPath(material.id)} state={{ sectionId: task.sectionId }} variant="quiet" size="icon" aria-label={`${material.title} 열기`} className="-mr-2"><BookOpen size={19} /></ButtonLink>
        )}
        {!task.done && !running && (
          <Button variant="quiet" size="icon" aria-label={`${task.title} 공부 시작`} onClick={() => timer.start(task.id)} className="-mr-2 max-sm:hidden"><Play size={18} fill="currentColor" /></Button>
        )}
      </div>
      {logging && <StudyLog task={task} onClose={() => setLogging(false)} />}
    </li>
  )
}
