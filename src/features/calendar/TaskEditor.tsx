import { Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/Button'
import { DatePicker } from '@/components/DatePicker'
import { DeleteButton } from '@/components/DeleteButton'
import { Field, TextInput } from '@/components/Field'
import { Select } from '@/components/Select'
import { Sheet } from '@/components/Sheet'
import { SubjectShape } from '@/components/SubjectShape'
import { TimePicker } from '@/components/TimePicker'
import { useActiveProject, useCreateTask, useDeleteTask, useMaterials, useSubjects, useToday, useUpdateTask } from '@/data/hooks'
import { scopeProblem } from '@/data/pages'
import { doneIds, sectionChoices } from '@/data/progress'
import { taskChangeOf, type TaskChange } from '@/data/repeats'
import type { NewTask, StudyTask, TaskSlot } from '@/data/types'
import { TaskProblem } from '@/features/coding/TaskProblem'
import { usePdfPages } from '@/features/library/usePdfPages'
import { useStudiedSeconds, useTimer } from '@/features/timer/TimerProvider'
import { TimerRecords } from '@/features/timer/TimerRecords'
import { StudyLog } from '@/features/today/StudyLog'
import { dateRange, duration, shortDate, daysBetween } from '@/lib/date'
import { notify } from '@/lib/notify'
import { NewTasksReview, TaskScope } from './RepeatReview'

/** 저장하기 전에 확인할 반복 일정 */
type Step =
  | { kind: 'add'; input: NewTask; dates: string[] }
  | { kind: 'change'; change: TaskChange; patch: Partial<NewTask> }
  | { kind: 'delete' }

/** 일정 추가와 수정에 함께 쓴다. */
export function TaskEditor({ task, slot, top, onClose }: { task?: StudyTask; slot?: TaskSlot; top?: ReactNode; onClose: () => void }) {
  const { subjects: open, archived, byId } = useSubjects()
  // 보관한 과목에는 새로 넣을 수 없지만, 이미 그 과목인 일정은 그대로 둔다.
  const subjects = [...open, ...archived.filter((s) => s.id === task?.subjectId)]
  const project = useActiveProject()
  const materials = useMaterials()
  const timer = useTimer()
  const create = useCreateTask()
  const update = useUpdateTask()
  const remove = useDeleteTask()
  const today = useToday()
  const [logging, setLogging] = useState(false)
  const [subjectId, setSubjectId] = useState(task?.subjectId ?? subjects[0]?.id ?? '')
  const [materialId, setMaterialId] = useState(task?.materialId ?? '')
  const [sectionId, setSectionId] = useState(task?.sectionId ?? '')
  const [repeat, setRepeat] = useState<'none' | 'day' | 'week'>('none')
  const [repeatUntil, setRepeatUntil] = useState(project.endDate)
  const [step, setStep] = useState<Step | null>(null)
  const selected = materials.find((m) => m.id === materialId && m.subjectId === subjectId)
  const [showDone, setShowDone] = useState(false)
  // 이미 연결했거나 방금 고른 항목은 완료했어도 목록에서 빼지 않는다.
  const choices = selected ? sectionChoices(selected, showDone, [sectionId, task?.sectionId]) : []
  const start = task ?? slot
  const { pages } = usePdfPages(selected)
  const [scope, setScope] = useState(task?.scope ?? '')
  const scopeError = scopeProblem(scope, pages)
  const scopeInput = useRef<HTMLInputElement>(null)
  useEffect(() => { scopeInput.current?.setCustomValidity(scopeError ?? '') }, [scopeError])

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const text = (k: string) => String(f.get(k)).trim()
    const input = {
      subjectId: text('subjectId'), title: text('title'), scope: text('scope'), date: text('date'),
      startTime: text('startTime'), plannedMinutes: Number(f.get('plannedMinutes')), materialId: text('materialId') || undefined,
      ...(import.meta.env.VITE_DATA_SOURCE === 'supabase'
        ? { locked: f.has('locked'), sectionId: selected?.sections.some((section) => section.id === sectionId) ? sectionId : undefined }
        : {}),
    }
    if (!task && repeat !== 'none') {
      if (daysBetween(input.date, repeatUntil) < 0 || daysBetween(input.date, repeatUntil) > 365) {
        notify('반복 기간은 시작일부터 최대 365일까지 선택해 주세요.')
        return
      }
      const dates = dateRange(input.date, repeatUntil).filter((_, index) => repeat === 'day' || index % 7 === 0)
      setStep({ kind: 'add', input, dates })
      return
    }
    if (task?.repeatId) {
      const change = taskChangeOf(task, input)
      if (change) setStep({ kind: 'change', change, patch: input })
      else onClose()
      return
    }
    if (task) update.mutate({ id: task.id, patch: input })
    else create.mutate(input, { onSuccess: () => notify('일정을 추가했어요') })
    onClose()
  }

  // 오늘 일정은 바로 끝내고, 다른 날 일정은 언제 공부했는지 묻는다.
  const toggleDone = (t: StudyTask) => {
    if (!t.done && t.date !== today) return setLogging(true)
    timer.setDone(t.id, !t.done)
    onClose()
  }
  const studied = useStudiedSeconds(task ?? null)
  const timing = timer.hasRunningSession && timer.task?.id === task?.id
  const linked = task?.sectionId ? materials.find((m) => m.id === task.materialId)?.sections.find((s) => s.id === task.sectionId) : undefined
  const erase = () => {
    if (!task) return
    // 계정 모드에서는 서버가 재던 구간까지 남기고, 예시 모드에서는 먼저 멈춰야 시간이 남는다.
    if (timing && import.meta.env.VITE_DATA_SOURCE !== 'supabase') timer.pause()
    // 목록에서 바로 사라져 이 창도 닫히므로, 저장 결과는 창과 상관없이 알린다.
    remove.mutateAsync({ id: task.id }).then(() => notify('일정을 삭제했어요'), () => {})
    onClose()
  }
  if (task && logging) return <StudyLog key="log" task={task} onClose={onClose} />

  const deleteNote = task && [
    `${shortDate(task.date)} ${task.title} 일정을 삭제할까요?`,
    (studied > 0 || timing) && `${studied >= 60 ? `공부한 ${duration(studied / 60)}과` : '공부한 시간과'} 타이머 기록은 리포트에 남아요.`,
    task.done && linked && !linked.done && `이 일정으로 완료한 단원(${linked.title})은 미완료로 돌아가요.`,
  ].filter(Boolean).join(' ')
  const back = () => setStep(null)

  return (
    <Sheet title={!step ? task ? '일정 수정' : '일정 추가' : step.kind === 'add' ? '반복 일정 추가' : step.kind === 'change' ? '반복 일정 수정' : '반복 일정 삭제'} onClose={onClose}>
      {step?.kind === 'add' && <NewTasksReview input={step.input} dates={step.dates} onBack={back} onClose={onClose} />}
      {task && step?.kind === 'change' && <TaskScope task={task} change={step.change} onBack={back} onClose={onClose} onOne={() => { update.mutate({ id: task.id, patch: step.patch }); onClose() }} />}
      {task && step?.kind === 'delete' && <TaskScope task={task} change={null} oneNote={deleteNote} onBack={back} onClose={onClose} onOne={erase} />}
      {/* 돌아왔을 때 적던 값이 남도록 지우지 않고 숨긴다. */}
      <div hidden={step !== null}>
      {top}
      {task?.done && task.doneOn && (
        <div className="mb-6 flex items-center justify-between gap-3 border-y border-line py-3">
          <p>{task.doneOn === today ? '오늘' : `${shortDate(task.doneOn)}에`} 끝냈어요. {duration((task.studiedSeconds + task.loggedSeconds) / 60)} 공부했어요.</p>
          <Button variant="quiet" className="-mr-3 !px-3" onClick={() => setLogging(true)}>기록 고치기</Button>
        </div>
      )}
      {task && <TaskProblem task={task} />}
      {task && import.meta.env.VITE_DATA_SOURCE === 'supabase' && <TimerRecords taskId={task.id} />}
      <form onSubmit={submit} className="space-y-5">
        <Field label="과목">
          <Select name="subjectId" value={subjectId} onChange={(value) => { setSubjectId(value); setMaterialId(''); setSectionId('') }}
            options={subjects.map((s) => ({ value: s.id, label: s.name, icon: <SubjectShape shape={s.shape} color={s.color} fill={1} size={22} /> }))} />
        </Field>
        <Field label="할 공부"><TextInput name="title" required defaultValue={task?.title} placeholder="예: Part 5 관계사" /></Field>
        <div>
          <Field label="범위" hint={pages && !scopeError ? `연결한 PDF는 모두 ${pages}쪽이에요.` : undefined}><TextInput ref={scopeInput} name="scope" value={scope} onChange={(event) => setScope(event.target.value)} aria-invalid={Boolean(scopeError)} placeholder={pages ? `예: 1~${Math.min(pages, 10)}쪽` : '예: 142~158쪽'} /></Field>
          {scopeError && <p role="alert" className="mt-1.5 text-caption text-danger">{scopeError}</p>}
        </div>
        <Field label="자료">
          <Select
            name="materialId" value={materialId} onChange={(value) => { setMaterialId(value); setSectionId('') }}
            options={[{ value: '', label: '연결 안 함' }, ...materials.filter((m) => m.subjectId === subjectId).map((m) => ({ value: m.id, label: m.title, detail: byId(m.subjectId).name }))]}
          />
        </Field>
        {import.meta.env.VITE_DATA_SOURCE === 'supabase' && !!selected?.sections.length && (
          <div>
            {choices.length > 0 ? (
              <Field label="단원 또는 강의">
                <Select value={choices.some((section) => section.id === sectionId) ? sectionId : ''} onChange={setSectionId}
                  options={[{ value: '', label: '연결 안 함' }, ...choices.map((section) => ({ value: section.id, label: section.title, detail: section.finished ? '완료' : undefined }))]} />
              </Field>
            ) : <><p className="font-medium">단원 또는 강의</p><p className="mt-1.5 text-muted">남은 학습 항목이 없어요</p></>}
            {doneIds(selected).size > 0 && <label className="mt-2.5 flex w-fit items-center gap-2">
              <input type="checkbox" checked={showDone} onChange={(event) => setShowDone(event.target.checked)} />완료한 항목도 보기
            </label>}
          </div>
        )}
        <Field label="날짜"><DatePicker name="date" required period={project} defaultValue={start?.date} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="시작"><TimePicker name="startTime" required defaultValue={start?.startTime} /></Field>
          <Field label="공부할 시간(분)"><TextInput type="number" name="plannedMinutes" required min={5} max={600} step={5} inputMode="numeric" defaultValue={start?.plannedMinutes} /></Field>
        </div>
        {import.meta.env.VITE_DATA_SOURCE === 'supabase' && <label className="flex items-center gap-2">
          <input type="checkbox" name="locked" defaultChecked={task?.locked} />자동 재조정에서 이 일정 잠그기
        </label>}
        {!task && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="반복"><Select value={repeat} onChange={setRepeat} options={[
              { value: 'none', label: '반복 안 함' }, { value: 'day', label: '매일' }, { value: 'week', label: '매주' },
            ]} /></Field>
            {repeat !== 'none' && <Field label="반복 종료일"><DatePicker period={project} value={repeatUntil} onChange={setRepeatUntil} required /></Field>}
          </div>
        )}
        {task?.repeatId && <p className="text-caption text-muted">반복하는 일정이에요. 저장하거나 삭제할 때 어디까지 바꿀지 골라요.</p>}
        <div className="flex gap-2 pt-3">
          <Button type="submit" size="lg" className="flex-1">{task ? '저장하기' : repeat === 'none' ? '추가하기' : '만들 일정 확인하기'}</Button>
          {task && <Button variant="outline" size="lg" onClick={() => toggleDone(task)}>{task.done ? '완료 취소' : '완료'}</Button>}
        </div>
        {task && (task.repeatId
          ? <Button variant="quiet" className="-ml-3 !text-danger" onClick={() => setStep({ kind: 'delete' })}><Trash2 size={18} />일정 삭제</Button>
          : <DeleteButton label="일정 삭제" pending={remove.isPending} onDelete={erase} warning={deleteNote ?? ''} />)}
      </form>
      </div>
    </Sheet>
  )
}
