import { Button } from '@/components/Button'
import { Field, TextInput } from '@/components/Field'
import { useUpdateMaterial } from '@/data/hooks'
import { mustReenter, PAGE_UNIT, pagesDiffer } from '@/data/pages'
import type { Material } from '@/data/types'
import { notify } from '@/lib/notify'

/** 적어 둔 분량이 PDF와 다르면 알리고 고치게 한다. 완료 분량은 사용자가 적은 값으로만 바꾼다. */
export function PageFix({ material: m, pages }: { material: Material; pages: number | undefined }) {
  const update = useUpdateMaterial()
  if (!pages || !pagesDiffer(m, pages)) return null
  const ask = mustReenter(m, pages)
  return (
    <form
      aria-label="전체 분량 고치기" className="mb-6 max-w-xl rounded-2xl bg-butter px-5 py-4"
      onSubmit={(event) => {
        event.preventDefault()
        const completed = ask ? Number(new FormData(event.currentTarget).get('completed')) : m.completed
        update.mutate({ id: m.id, patch: { total: pages, unit: PAGE_UNIT, completed } }, { onSuccess: () => notify(`전체 분량을 ${pages}쪽으로 고쳤어요`) })
      }}
    >
      <p className="font-semibold">이 PDF는 {pages}쪽이에요. 적어 둔 전체 분량({m.total}{m.unit})과 달라요.</p>
      {ask && (
        <div className="mt-3 max-w-60">
          <Field label="실제로 공부한 쪽" hint={`지금 적혀 있는 완료 분량: ${m.completed}${m.unit}`}>
            <TextInput type="number" name="completed" required min={0} max={pages} inputMode="numeric" />
          </Field>
        </div>
      )}
      <Button type="submit" className="mt-3" disabled={update.isPending}>{pages}쪽으로 고치기</Button>
    </form>
  )
}
