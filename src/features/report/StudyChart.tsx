import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts'
import type { Report } from '@/data/types'
import { duration } from '@/lib/date'

type Bucket = Report['buckets'][number]

/** 과목 색은 색만으로 구별되지 않아 여기서는 쓰지 않는다. 공부한 시간은 ink, 계획은 회색이다. */
export function StudyChart({ buckets, unit }: { buckets: Bucket[]; unit: string }) {
  const max = Math.max(60, ...buckets.flatMap((b) => [b.plannedMinutes, b.studiedMinutes]))
  const step = max > 240 ? 120 : 60
  const ticks = Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step)
  const today = buckets.find((b) => b.isNow)?.label
  return (
    <figure>
      <figcaption className="mb-4 flex gap-5 text-caption">
        <span className="flex items-center gap-2"><span className="size-3 rounded-[3px] bg-ink" />공부한 시간</span>
        <span className="flex items-center gap-2"><span className="size-3 rounded-[3px] bg-[#c4c4bd]" />계획한 시간</span>
      </figcaption>
      <ResponsiveContainer width="100%" height={300}>
        <BarChart data={buckets} barGap={2} margin={{ top: 8, right: 0, bottom: 0, left: -8 }} accessibilityLayer>
          <CartesianGrid vertical={false} stroke="var(--color-line)" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: 'var(--color-ink)' }} interval="preserveStartEnd" height={32}
            tick={({ x, y, payload }) => (
              <text x={x} y={Number(y) + 14} textAnchor="middle" fontSize={13} fill={payload.value === today ? 'var(--color-ink)' : 'var(--color-muted)'} fontWeight={payload.value === today ? 700 : 400}>{payload.value}</text>
            )} />
          <YAxis ticks={ticks} domain={[0, ticks.at(-1)!]} tickFormatter={(m: number) => `${m / 60}시간`} tickLine={false} axisLine={false} width={58} tick={{ fontSize: 13, fill: 'var(--color-muted)' }} />
          <Tooltip cursor={{ fill: 'var(--color-ink)', fillOpacity: 0.05 }} isAnimationActive={false}
            content={({ active, payload }: TooltipContentProps) => {
              const b = payload?.[0]?.payload as Bucket | undefined
              return active && b ? (
                <div className="rounded-xl border border-ink bg-paper px-4 py-3 text-caption">
                  <p className="font-semibold">{b.label}{unit}</p><p>공부 {duration(b.studiedMinutes)}</p><p className="text-muted">계획 {duration(b.plannedMinutes)}</p>
                </div>
              ) : null
            }} />
          <Bar dataKey="studiedMinutes" fill="var(--color-ink)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
          <Bar dataKey="plannedMinutes" fill="#c4c4bd" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
      <details className="mt-3">
        <summary className="w-fit py-2 text-caption text-muted underline underline-offset-4">표로 보기</summary>
        <table className="mt-2 w-full max-w-lg text-left">
          <thead><tr className="border-b border-ink"><th className="py-2 font-medium">구간</th><th className="font-medium">공부</th><th className="font-medium">계획</th></tr></thead>
          <tbody>{buckets.map((b) => <tr key={b.label} className="border-b border-line"><td className="py-2">{b.label}{unit}</td><td>{duration(b.studiedMinutes)}</td><td>{duration(b.plannedMinutes)}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  )
}
