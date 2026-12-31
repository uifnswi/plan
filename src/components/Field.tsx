import { createContext, use, useId, type ComponentProps, type ReactNode } from 'react'

export const control = 'w-full rounded-xl border border-ink/35 bg-white px-4 text-body transition-colors placeholder:text-muted hover:border-ink focus:border-ink disabled:bg-wash disabled:hover:border-ink/35'

/** Field 안의 입력이 라벨과 도움말에 연결되도록 id를 내려 준다. */
export const FieldContext = createContext<{ id: string; labelId: string; hintId?: string } | null>(null)
const useFieldProps = () => {
  const field = use(FieldContext)
  return { id: field?.id, 'aria-describedby': field?.hintId }
}

export const TextInput = ({ className = '', ...rest }: ComponentProps<'input'>) =>
  <input {...useFieldProps()} className={`${control} h-12 ${className}`} {...rest} />

export const TextArea = ({ className = '', ...rest }: ComponentProps<'textarea'>) =>
  <textarea {...useFieldProps()} className={`${control} min-h-24 py-3 ${className}`} {...rest} />

/** 라벨과 입력 하나를 묶는다. 라벨을 누르면 입력으로 이동한다. */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const id = useId()
  const labelId = `${id}-label`
  const hintId = hint ? `${id}-hint` : undefined
  return (
    <FieldContext value={{ id, labelId, hintId }}>
      <div className="min-w-0">
        <label id={labelId} htmlFor={id} className="mb-1.5 block w-fit font-medium">{label}</label>
        {children}
        {hint && <p id={hintId} className="mt-1.5 text-caption text-muted">{hint}</p>}
      </div>
    </FieldContext>
  )
}
