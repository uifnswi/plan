import { useState } from 'react'

/** 유형은 풀이의 힌트가 되므로 누를 때만 보여 준다. */
export function HiddenTypes({ text, label = '유형 보기' }: { text: string; label?: string }) {
  const [shown, show] = useState(false)
  return shown
    ? <p className="text-caption text-muted">{text}</p>
    : <button type="button" aria-label={label} onClick={() => show(true)} className="py-1 text-caption text-muted underline underline-offset-4">유형 보기</button>
}
