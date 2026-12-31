import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { Button } from './Button'

/** 데스크톱에서는 오른쪽, 모바일에서는 아래에서 열리는 편집 창. 열 때만 렌더링한다. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
      className="sheet fixed m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-3xl bg-paper text-ink backdrop:bg-ink/40 md:mt-0 md:ml-auto md:h-dvh md:max-h-none md:w-[30rem] md:rounded-none"
    >
      <div className="px-6 pt-5 pb-8 md:px-9 md:pt-8">
        <div className="mb-7 flex items-center justify-between gap-4">
          <h2 className="text-heading font-semibold">{title}</h2>
          <Button variant="quiet" size="icon" aria-label="닫기" onClick={onClose} className="-mr-2"><X size={22} /></Button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
