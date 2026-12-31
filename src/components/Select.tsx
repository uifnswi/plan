import { Check, ChevronDown } from 'lucide-react'
import type { KeyboardEvent, ReactNode } from 'react'
import { Picker, usePickerValue, type PickerProps } from './Picker'

export interface SelectOption<T extends string = string> { value: T; label: string; icon?: ReactNode; detail?: string }

interface SelectProps<T extends string> extends Omit<PickerProps, 'onChange'> {
  options: SelectOption<T>[]
  onChange?: (value: T) => void
  look?: 'box' | 'line'
}

/** 목록에서 하나 고르기. 처음 값을 주지 않으면 첫 번째 항목을 고른 상태로 시작한다. */
export function Select<T extends string>({ options, look, name, label, value, defaultValue, onChange }: SelectProps<T>) {
  const [picked, pick] = usePickerValue({ value, defaultValue: defaultValue ?? options[0]?.value, onChange: (v) => onChange?.(v as T) })
  const current = options.find((o) => o.value === picked)

  const move = (e: KeyboardEvent<HTMLUListElement>, close: () => void) => {
    const items = [...e.currentTarget.children] as HTMLElement[]
    const at = items.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Tab') return close()
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); items[at]?.click(); return }
    const typed = e.key.length === 1 ? e.key.toLowerCase() : ''
    const next = {
      ArrowDown: Math.min(at + 1, items.length - 1), ArrowUp: Math.max(at - 1, 0), Home: 0, End: items.length - 1,
    }[e.key] ?? (typed ? options.findIndex((o) => o.label.toLowerCase().startsWith(typed)) : -1)
    if (next < 0) return
    e.preventDefault()
    items[next]?.focus()
  }

  return (
    <Picker
      name={name} label={label} value={picked} look={look} popup="listbox" panelClass="p-1.5"
      icon={<ChevronDown size={20} />}
      display={<>{current?.icon}<span className="truncate">{current?.label}</span></>}
    >
      {(close) => (
        <ul role="listbox" aria-label={label ?? '고르기'} onKeyDown={(e) => move(e, close)}>
          {options.map((o) => {
            const on = o.value === picked
            return (
              <li
                key={o.value} role="option" aria-selected={on} tabIndex={-1} data-autofocus={on || undefined}
                onClick={() => { pick(o.value); close() }}
                className="flex min-h-12 cursor-pointer items-center gap-3 rounded-[10px] px-3 py-2 outline-offset-[-2.5px] hover:bg-wash focus:bg-wash aria-selected:font-semibold"
              >
                {o.icon}
                <span className="min-w-0 grow">{o.label}</span>
                {o.detail && <span className="max-w-2/5 text-right text-caption font-medium text-muted">{o.detail}</span>}
                <Check size={18} strokeWidth={2.25} aria-hidden="true" className={`shrink-0 ${on ? '' : 'invisible'}`} />
              </li>
            )
          })}
        </ul>
      )}
    </Picker>
  )
}
