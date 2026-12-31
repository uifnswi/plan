interface Props<T extends string> {
  label: string
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}

export function FilterTabs<T extends string>({ label, options, value, onChange }: Props<T>) {
  return (
    <div role="group" aria-label={label} className="-mx-5 flex gap-1 overflow-x-auto px-5 py-1 [scrollbar-width:none] md:mx-0 md:shrink-0 md:px-0">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className="h-11 shrink-0 rounded-full px-4 text-[0.9375rem] font-medium text-muted transition-colors hover:text-ink aria-pressed:bg-ink aria-pressed:text-paper"
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
