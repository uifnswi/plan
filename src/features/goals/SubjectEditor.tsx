import { useState, type FormEvent } from 'react'
import { Button } from '@/components/Button'
import { DeleteButton } from '@/components/DeleteButton'
import { DatePicker } from '@/components/DatePicker'
import { Field, TextArea, TextInput } from '@/components/Field'
import { Select } from '@/components/Select'
import { Sheet } from '@/components/Sheet'
import { SubjectShape } from '@/components/SubjectShape'
import { useActiveProject, useDeleteSubject, useSaveSubject, useSubjects } from '@/data/hooks'
import type { ColorToken, ShapeKind, Subject } from '@/data/types'
import { notify } from '@/lib/notify'

const looks: { color: ColorToken; shape: ShapeKind; name: string }[] = [
  { color: 'apricot', shape: 'blossom', name: '살구색 꽃' },
  { color: 'sky', shape: 'scallop', name: '하늘색 물결' },
  { color: 'lime', shape: 'clover', name: '연두색 클로버' },
  { color: 'pink', shape: 'pebble', name: '분홍색 조약돌' },
  { color: 'lilac', shape: 'hexagon', name: '연보라색 육각형' },
  { color: 'butter', shape: 'clover', name: '노란색 클로버' },
  { color: 'butter', shape: 'scallop', name: '노란색 물결' },
  { color: 'butter', shape: 'hexagon', name: '노란색 육각형' },
]
export const frequencies = ['매일', '주 6회', '주 5회', '주 4회', '주 3회', '주 2회', '주 1회']
export const priorityLabel = { 1: '높음', 2: '보통', 3: '낮음' } as const

export function SubjectEditor({ subject, onClose }: { subject?: Subject; onClose: () => void }) {
  const project = useActiveProject()
  const save = useSaveSubject()
  const remove = useDeleteSubject()
  const { subjects } = useSubjects()
  const used = (l: (typeof looks)[number]) => subjects.some((s) => s.id !== subject?.id && s.color === l.color && s.shape === l.shape)
  const [look, setLook] = useState(() =>
    looks.find((l) => l.color === subject?.color && l.shape === subject.shape) ?? looks.find((l) => !used(l)) ?? looks[0]!)

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const text = (k: string) => String(f.get(k)).trim()
    save.mutate({
      id: subject?.id,
      input: {
        name: text('name'), currentLevel: text('currentLevel'), goal: text('goal'), examDate: text('examDate') || null,
        priority: Number(f.get('priority')) as Subject['priority'], minimumFrequency: text('minimumFrequency'),
        note: text('note') || undefined, color: look.color, shape: look.shape,
      },
    }, { onSuccess: () => notify(subject ? '목표를 저장했어요' : '과목을 추가했어요') })
    onClose()
  }

  return (
    <Sheet title={subject ? `${subject.name} 목표` : '과목 추가'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-5">
        <Field label="과목 이름"><TextInput name="name" required defaultValue={subject?.name} placeholder="예: 토익" /></Field>
        <fieldset>
          <legend className="mb-1.5 font-medium">과목 도형</legend>
          <div className="flex flex-wrap gap-1">
            {looks.filter((l) => !used(l)).map((l) => (
              <button key={l.name} type="button" aria-label={l.name} aria-pressed={l === look} onClick={() => setLook(l)} className="grid size-13 place-items-center rounded-xl border border-transparent aria-pressed:border-ink">
                <SubjectShape shape={l.shape} color={l.color} fill={1} size={34} />
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <Field label="현재 실력"><TextInput name="currentLevel" required defaultValue={subject?.currentLevel} placeholder="예: 495점" /></Field>
          <Field label="목표"><TextInput name="goal" required defaultValue={subject?.goal} placeholder="예: 800점" /></Field>
        </div>
        <Field label="시험일" hint="아직 정하지 않았다면 비워 두세요."><DatePicker name="examDate" period={project} defaultValue={subject?.examDate ?? ''} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="우선순위"><Select name="priority" defaultValue={String(subject?.priority ?? 2)} options={([1, 2, 3] as const).map((n) => ({ value: String(n), label: priorityLabel[n] }))} /></Field>
          <Field label="최소 학습 빈도"><Select name="minimumFrequency" defaultValue={subject?.minimumFrequency ?? '주 3회'} options={frequencies.map((x) => ({ value: x, label: x }))} /></Field>
        </div>
        <Field label="추가 요구사항"><TextArea name="note" defaultValue={subject?.note} placeholder="예: 단어는 아침에 외우고 싶어요" /></Field>
        <Button type="submit" size="lg" className="w-full">{subject ? '저장하기' : '추가하기'}</Button>
        {subject && (
          <DeleteButton
            label="과목 삭제" warning={`${subject.name}의 목표와 진도, 캘린더 일정, 책장의 자료가 모두 사라져요.`} pending={remove.isPending}
            onDelete={() => remove.mutate(subject.id, { onSuccess: () => { notify('과목을 삭제했어요'); onClose() } })}
          />
        )}
      </form>
    </Sheet>
  )
}
