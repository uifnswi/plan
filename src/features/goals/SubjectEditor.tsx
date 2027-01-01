import { useState, type FormEvent } from 'react'
import { Button } from '@/components/Button'
import { DatePicker } from '@/components/DatePicker'
import { Field, TextArea, TextInput } from '@/components/Field'
import { Select } from '@/components/Select'
import { Sheet } from '@/components/Sheet'
import { SubjectShape } from '@/components/SubjectShape'
import { useActiveProject, useArchiveSubject, useDeleteSubject, useSaveSubject, useSubjects } from '@/data/hooks'
import type { ColorToken, ShapeKind, Subject } from '@/data/types'
import { useTimer } from '@/features/timer/TimerProvider'
import { notify } from '@/lib/notify'
import { PermanentDelete } from './PermanentDelete'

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
  const archive = useArchiveSubject()
  const timer = useTimer()
  const { subjects, archived } = useSubjects()
  const used = (l: (typeof looks)[number], among = subjects) => among.some((s) => s.id !== subject?.id && s.color === l.color && s.shape === l.shape)
  const [look, setLook] = useState(() =>
    looks.find((l) => l.color === subject?.color && l.shape === subject.shape)
    // 보관한 과목의 도형도 다시 쓸 수 있지만, 리포트에서 헷갈리지 않게 남는 도형부터 고른다.
    ?? looks.find((l) => !used(l, [...subjects, ...archived])) ?? looks.find((l) => !used(l)) ?? looks[0]!)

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

  const setArchived = (on: boolean) => {
    if (!subject) return
    // 계정 모드에서는 보관하는 순간 서버가 재던 타이머를 멈춘다.
    if (on && timer.task?.subjectId === subject.id && import.meta.env.VITE_DATA_SOURCE !== 'supabase') timer.pause()
    archive.mutate({ id: subject.id, archived: on }, { onSuccess: () => { notify(on ? '과목을 보관했어요. 기록은 그대로 남아 있어요.' : '과목을 다시 활성화했어요'); onClose() } })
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
      </form>
      {subject && (
        <div className="mt-8 space-y-6">
          <div className="border-t border-line pt-6">
            <p className="mb-4 text-muted">{subject.archivedAt ? '보관한 과목이에요. 다시 활성화하면 남은 일정이 오늘과 캘린더에 다시 보여요.' : '보관하면 학습 목록, 새 일정, 자동 재조정, 알림에서 빠져요. 일정과 공부 기록, 자료는 모두 남아요.'}</p>
            <Button variant="outline" disabled={archive.isPending} onClick={() => setArchived(!subject.archivedAt)}>{subject.archivedAt ? '다시 활성화' : '과목 보관하기'}</Button>
          </div>
          <PermanentDelete
            kind="과목" name={subject.name} subjectId={subject.id} archived={Boolean(subject.archivedAt)} pending={remove.isPending}
            onDelete={() => remove.mutate(subject.id, { onSuccess: () => { notify('과목을 영구 삭제했어요'); onClose() } })}
          />
        </div>
      )}
    </Sheet>
  )
}
