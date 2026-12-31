import { useState } from 'react'
import { Button } from '@/components/Button'
import { DatePicker } from '@/components/DatePicker'
import { Field, TextInput } from '@/components/Field'
import { FilterTabs } from '@/components/FilterTabs'
import { Sheet } from '@/components/Sheet'
import { useActiveProject, useLogStudy, useSubjects, useToday } from '@/data/hooks'
import type { StudyTask } from '@/data/types'
import { addDays, duration, shortDate } from '@/lib/date'
import { notify } from '@/lib/notify'

/** 타이머를 쓰지 않은 공부를 직접 적는다. 일정이 잡힌 날과 실제로 공부한 날은 다를 수 있다. */
export function StudyLog({ task, onClose }: { task: StudyTask; onClose: () => void }) {
  const today = useToday()
  const project = useActiveProject()
  const { byId } = useSubjects()
  const log = useLogStudy()
  const yesterday = addDays(today, -1)
  const near = task.date < today ? task.date : yesterday
  const first = task.doneOn ?? today
  const [choice, setChoice] = useState(first === today || first === near ? first : 'other')
  const [other, setOther] = useState(first)
  const timed = Math.floor(task.studiedSeconds / 60)

  return (
    <Sheet title="공부 기록" onClose={onClose}>
      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault()
          const doneOn = choice === 'other' ? other : choice
          const minutes = Number(new FormData(e.currentTarget).get('minutes'))
          log.mutate({ id: task.id, doneOn, loggedSeconds: minutes * 60 })
          notify(doneOn === today ? '오늘 공부한 것으로 기록했어요' : `${shortDate(doneOn)}에 공부한 것으로 기록했어요`)
          onClose()
        }}
      >
        <div className="border-y border-line py-4">
          <p className="text-item font-semibold">{task.title}</p>
          <p className="text-muted">{byId(task.subjectId).name}, {task.date === today ? '오늘' : shortDate(task.date)} 일정</p>
        </div>
        <div>
          <p className="mb-1.5 font-medium">언제 공부했어요?</p>
          <FilterTabs
            label="공부한 날" value={choice} onChange={setChoice}
            options={[{ value: today, label: '오늘' }, { value: near, label: near === yesterday ? '어제' : shortDate(near) }, { value: 'other', label: '다른 날' }]}
          />
          {choice === 'other' && <div className="mt-2"><DatePicker label="공부한 날" required max={today} period={project} value={other} onChange={setOther} /></div>}
        </div>
        <Field label={timed ? '더 공부한 시간(분)' : '공부한 시간(분)'} hint={timed ? `타이머로 잰 ${duration(timed)}에 더해져요.` : undefined}>
          <TextInput type="number" name="minutes" required min={0} max={600} inputMode="numeric" defaultValue={task.loggedSeconds ? Math.round(task.loggedSeconds / 60) : Math.max(task.plannedMinutes - timed, 0)} />
        </Field>
        <Button type="submit" size="lg" className="w-full">{task.done ? '기록 저장하기' : '완료로 기록하기'}</Button>
      </form>
    </Sheet>
  )
}
