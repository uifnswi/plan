import { Check } from 'lucide-react'
import { Button } from '@/components/Button'
import { TextInput } from '@/components/Field'
import { useUpdateMaterial } from '@/data/hooks'
import type { Material, Subject } from '@/data/types'
import { colorVar } from '@/lib/colors'
import { notify } from '@/lib/notify'

export function ProgressForm({ material: m }: { material: Material }) {
  const update = useUpdateMaterial()
  return (
    <form
      key={`${m.id}-${m.completed}`}
      className="flex max-w-sm items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        update.mutate({ id: m.id, patch: { completed: Number(new FormData(e.currentTarget).get('completed')) } }, { onSuccess: () => notify('진도를 저장했어요') })
      }}
    >
      <label className="flex-1"><span className="mb-1.5 block font-medium">어디까지 했나요? ({m.unit})</span><TextInput type="number" name="completed" required min={0} max={m.total} defaultValue={m.completed} inputMode="numeric" /></label>
      <Button type="submit" variant="outline" className="!h-12">저장</Button>
    </form>
  )
}

export function Contents({ material: m, subject }: { material: Material; subject: Subject }) {
  const update = useUpdateMaterial()
  const next = m.sections.find((s) => !s.done)
  return (
    <div>
      <h2 className="border-b border-ink pb-3 text-item font-semibold">목차</h2>
      {m.sections.length === 0 && <p className="py-4 text-muted">목차를 적지 않은 자료예요.</p>}
      <ol>
        {m.sections.map((s) => (
          <li key={s.id}>
            <button
              type="button" role="checkbox" aria-checked={s.done} aria-label={`${s.title} 완료`}
              onClick={() => update.mutate({ id: m.id, patch: { sections: m.sections.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)) } })}
              className="flex w-full items-center gap-4 border-b border-line py-4 text-left hover:border-ink"
            >
              <span className={`grid size-6 shrink-0 place-items-center rounded-full border ${s.done ? 'border-ink bg-ink text-paper' : 'border-ink/50'}`}>{s.done && <Check size={15} strokeWidth={2.5} />}</span>
              <span className={`flex-1 ${s.done ? 'text-muted' : s === next ? 'font-semibold' : ''}`}>
                {s.title}{s === next && <span className="ml-3 rounded-full px-2.5 py-1 text-caption font-medium whitespace-nowrap" style={{ background: colorVar(subject.color) }}>지금 여기</span>}
              </span>
              <span className="shrink-0 text-muted">{s.range}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  )
}
