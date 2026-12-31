interface Props { label: string; checked: boolean; onChange: (checked: boolean) => void }

export const Switch = ({ label, checked, onChange }: Props) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className="group grid h-11 w-14 shrink-0 place-items-center"
  >
    <span className="flex h-8 w-14 items-center rounded-full border border-ink bg-paper p-1 transition-colors group-aria-checked:bg-ink">
      <span className="size-5.5 rounded-full border border-ink bg-paper transition-transform duration-200 group-aria-checked:translate-x-6" />
    </span>
  </button>
)
