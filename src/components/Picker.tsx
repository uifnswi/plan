import { use, useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { control, FieldContext } from './Field'

export interface PickerProps {
  name?: string
  /** Field 밖에서 쓸 때의 이름 */
  label?: string
  value?: string
  defaultValue?: string
  onChange?: (value: string) => void
}

/** value를 주면 부모가, 주지 않으면 스스로 값을 관리한다. */
export function usePickerValue({ value, defaultValue = '', onChange }: PickerProps) {
  const [own, setOwn] = useState(defaultValue)
  return [value ?? own, (next: string) => { setOwn(next); onChange?.(next) }] as const
}

interface ShellProps {
  name?: string
  label?: string
  value: string
  display: ReactNode
  icon: ReactNode
  popup: 'listbox' | 'dialog'
  /** 값이 잘못됐을 때 폼 제출을 막고 보여 줄 문장 */
  problem?: string
  look?: 'box' | 'line'
  panelClass: string
  /** 여는 순간 `data-autofocus`가 붙은 요소로 초점이 간다. */
  children: (close: () => void) => ReactNode
}

const EDGE = 8

/** Select, DatePicker, TimePicker가 함께 쓰는 버튼과 뜨는 창. 바깥을 누르거나 Esc를 누르면 닫힌다. */
export function Picker({ name, label, value, display, icon, popup, problem, look = 'box', panelClass, children }: ShellProps) {
  const field = use(FieldContext)
  const uid = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [tried, setTried] = useState(false)
  const error = tried ? problem : undefined

  useEffect(() => { input.current?.setCustomValidity(problem ?? '') }, [problem])

  const place = () => {
    const p = panel.current
    const t = trigger.current?.getBoundingClientRect()
    if (!p || !t) return
    p.style.minWidth = `${t.width}px`
    const { offsetHeight: h, offsetWidth: w } = p
    const below = t.bottom + 6
    const above = t.top - 6 - h
    const top = below + h <= innerHeight - EDGE ? below : above >= EDGE ? above : Math.max(EDGE, innerHeight - h - EDGE)
    p.style.top = `${top}px`
    p.style.left = `${Math.max(EDGE, Math.min(t.left, innerWidth - w - EDGE))}px`
  }
  useEffect(() => {
    if (!open) return
    const follow = (e: Event) => { if (!(e.target instanceof Node && panel.current?.contains(e.target))) place() }
    addEventListener('scroll', follow, true)
    addEventListener('resize', follow)
    return () => { removeEventListener('scroll', follow, true); removeEventListener('resize', follow) }
  }, [open])

  const close = () => { panel.current?.hidePopover(); trigger.current?.focus() }
  const leave = (e: FocusEvent) => {
    const to = e.relatedTarget
    if (to instanceof Node && !e.currentTarget.contains(to) && to !== trigger.current) panel.current?.hidePopover()
  }
  const openByKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    panel.current?.showPopover()
  }

  return (
    <div className="relative min-w-0 grow">
      <button
        ref={trigger} type="button" id={field?.id} popoverTarget={`${uid}-panel`} aria-haspopup={popup} aria-expanded={open}
        aria-labelledby={`${field?.labelId ?? `${uid}-name`} ${uid}-value`}
        aria-describedby={[field?.hintId, error && `${uid}-error`].filter(Boolean).join(' ') || undefined}
        onKeyDown={openByKey}
        className={`flex items-center justify-between gap-2 text-left ${look === 'box'
          ? `${control} h-12 aria-expanded:border-ink max-[359px]:px-2.5 ${error ? '!border-danger' : ''}`
          : 'h-11 max-w-full border-b border-ink text-item font-semibold'}`}
      >
        <span id={`${uid}-value`} className="flex min-w-0 items-center gap-2.5">{display}</span>
        <span aria-hidden="true" className="shrink-0">{icon}</span>
      </button>
      {!field && <span id={`${uid}-name`} className="sr-only">{label}</span>}
      <input
        ref={input} name={name} value={value} onChange={() => {}} tabIndex={-1} aria-hidden="true" autoComplete="off"
        className="pointer-events-none absolute bottom-0 left-0 size-px opacity-0"
        onInvalid={(e) => {
          e.preventDefault()
          setTried(true)
          if (e.currentTarget.form?.querySelector('input:invalid, textarea:invalid') === e.currentTarget) trigger.current?.focus()
        }}
      />
      {error && <p id={`${uid}-error`} className="mt-1.5 text-caption text-danger">{error}</p>}
      <div
        ref={panel} id={`${uid}-panel`} popover="auto" onBlur={leave}
        role={popup === 'dialog' ? 'dialog' : undefined} aria-labelledby={popup === 'dialog' ? field?.labelId ?? `${uid}-name` : undefined}
        onBeforeToggle={(e) => {
          if (e.newState !== 'open') return
          flushSync(() => setOpen(true))
          // 창이 그려지기 직전에 크기를 재서 자리를 잡는다.
          requestAnimationFrame(() => { place(); panel.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus() })
        }}
        onToggle={(e) => setOpen(e.newState === 'open')}
        className={`picker fixed inset-auto m-0 max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-2xl border border-ink bg-white text-ink ${panelClass}`}
      >
        {open && children(close)}
      </div>
    </div>
  )
}
