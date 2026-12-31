import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from './Button'

interface Props {
  label: string
  /** 함께 사라지는 것을 알린다. */
  warning: string
  pending?: boolean
  onDelete: () => void
}

/** 되돌릴 수 없는 삭제. 한 번 더 확인한 뒤에 지운다. */
export function DeleteButton({ label, warning, pending, onDelete }: Props) {
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return <Button variant="quiet" className="-ml-3 !text-danger" onClick={() => setAsking(true)}><Trash2 size={18} />{label}</Button>
  }
  return (
    <div role="group" aria-label={`${label} 확인`} className="border-t border-ink pt-5">
      <p className="mb-4">{warning}</p>
      <div className="flex gap-2">
        <Button autoFocus variant="outline" onClick={() => setAsking(false)}>그대로 두기</Button>
        <Button className="!bg-danger" disabled={pending} onClick={onDelete}>삭제하기</Button>
      </div>
    </div>
  )
}
