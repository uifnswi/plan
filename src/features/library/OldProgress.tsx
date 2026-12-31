import { Button } from '@/components/Button'
import { useSetSectionsDone, useUpdateMaterial } from '@/data/hooks'
import { unmarkedProgress } from '@/data/progress'
import type { Material } from '@/data/types'

/** 숫자로만 적어 둔 예전 진도를 강의별 완료 표시로 옮길지 묻는다. */
export function OldProgress({ material: m }: { material: Material }) {
  const mark = useSetSectionsDone()
  const update = useUpdateMaterial()
  const count = unmarkedProgress(m)
  if (!count) return null
  const pending = mark.isPending || update.isPending
  return (
    <div role="group" aria-label="예전 진도 옮기기" className="max-w-xl rounded-2xl bg-butter px-5 py-4">
      <p className="font-semibold">전에 {m.completed}강까지 봤다고 적어 두었어요. 목차의 앞 {count}강을 완료로 표시할까요?</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button disabled={pending} onClick={() => mark.mutate({ id: m.id, sectionIds: m.sections.slice(0, count).map((s) => s.id), done: true })}>완료로 표시</Button>
        <Button variant="quiet" disabled={pending} onClick={() => update.mutate({ id: m.id, patch: { completed: m.sections.filter((s) => s.done).length } })}>직접 표시할게요</Button>
      </div>
    </div>
  )
}
