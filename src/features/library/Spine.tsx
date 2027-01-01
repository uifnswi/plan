import { Play } from 'lucide-react'
import { progressOf } from '@/data/progress'
import type { Material, Subject } from '@/data/types'
import { colorVar } from '@/lib/colors'

/** 분량이 많을수록 두껍고, 종류에 따라 키와 생김새가 다르다. */
const build: Record<Material['kind'], { height: number; min: number; max: number }> = {
  textbook: { height: 400, min: 66, max: 104 },
  workbook: { height: 430, min: 70, max: 96 },
  youtube: { height: 330, min: 72, max: 72 },
  course: { height: 330, min: 72, max: 72 },
  coding: { height: 350, min: 88, max: 88 },
  custom: { height: 300, min: 50, max: 50 },
}

interface Props { material: Material; subject: Subject; selected: boolean; lean: boolean; onSelect: () => void }

export function Spine({ material: m, subject, selected, lean, onSelect }: Props) {
  const { height, min, max } = build[m.kind]
  const width = Math.min(max, Math.max(min, m.total / 5))
  const progress = progressOf(m)
  const ratio = progress.completed / progress.total
  const video = m.kind === 'youtube' || m.kind === 'course'
  const paperBound = m.kind === 'workbook' || m.kind === 'custom'
  return (
    <button
      type="button"
      title={m.title}
      aria-pressed={selected}
      aria-label={`${m.title}, ${subject.name}, ${Math.round(ratio * 100)}% 완료`}
      onClick={onSelect}
      className={`spine group relative shrink-0 origin-bottom-left transition-transform duration-300 ease-(--ease-settle) hover:-translate-y-3 aria-pressed:-translate-y-6 ${lean ? 'ml-9 -rotate-[7deg] hover:-rotate-[4deg] aria-pressed:rotate-0' : ''}`}
      style={{ width, height }}
    >
      {/* 책갈피: 읽은 만큼 아래로 내려온다 */}
      <span aria-hidden="true" className="absolute top-0 right-2 w-2.5 -translate-y-3 bg-ink [clip-path:polygon(0_0,100%_0,100%_100%,50%_calc(100%-6px),0_100%)]" style={{ height: 12 + ratio * (height - 24), zIndex: 1 }} />
      <span
        className="absolute inset-0 flex flex-col items-center justify-between overflow-hidden rounded-[3px] border border-ink py-4 pr-3"
        style={{ background: paperBound ? 'white' : colorVar(subject.color) }}
      >
        {paperBound && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1/4 border-t border-ink" style={{ background: colorVar(subject.color) }} />}
        {m.kind === 'coding' && <span aria-hidden="true" className="absolute inset-y-0 left-1.5 border-l-[5px] border-dotted border-ink" />}
        <span className={`min-h-0 overflow-hidden font-bold tracking-tight text-ellipsis whitespace-nowrap [writing-mode:vertical-rl] ${m.kind === 'custom' ? 'text-body' : 'text-[1.1875rem]'} ${paperBound ? 'max-h-3/4' : ''}`}>{m.title}</span>
        {video && <Play size={18} fill="currentColor" className="mt-2 shrink-0" />}
      </span>
    </button>
  )
}
