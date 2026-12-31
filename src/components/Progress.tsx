/** 얼마나 됐는지 보여 주는 가로 막대. ratio가 없으면 글만 보여 준다. */
export function Progress({ label, ratio }: { label: string; ratio?: number }) {
  const percent = ratio === undefined ? undefined : Math.min(100, Math.floor(ratio * 100))
  return (
    <div>
      <p className="text-caption text-muted tabular-nums" aria-live={percent === undefined ? 'polite' : 'off'}>{label}{percent !== undefined && ` ${percent}%`}</p>
      {percent !== undefined && (
        <div role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="mt-1.5 h-2 border border-ink">
          <div className="h-full bg-ink transition-[width] duration-200" style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  )
}
