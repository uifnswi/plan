import { Download } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/Button'
import { Progress } from '@/components/Progress'
import { repository } from '@/data'
import { FileError } from '@/data/fileRules'
import type { Material } from '@/data/types'
import { saveFile } from '@/lib/download'

/** 올린 원본 파일을 그대로 내려받는다. */
export function OriginalFile({ material: m, label = '내려받기' }: { material: Material; label?: string }) {
  const [state, setState] = useState<{ busy?: boolean; ratio?: number; error?: string }>({})
  const controller = useRef<AbortController>(null)
  useEffect(() => () => controller.current?.abort(), [])
  if (m.content?.type !== 'file') return null
  const { name } = m.content
  async function download() {
    const { signal } = controller.current = new AbortController()
    setState({ busy: true })
    try {
      const file = await repository.getMaterialFile(m, { signal, onProgress: (ratio) => { if (!signal.aborted) setState({ busy: true, ratio }) } })
      if (signal.aborted) return
      saveFile(file, name)
      setState({})
    } catch (error) {
      if (!signal.aborted) setState({ error: error instanceof FileError ? error.message : '파일을 받지 못했어요. 잠시 뒤 다시 시도해 주세요.' })
    }
  }
  return (
    <div className="min-w-0">
      <Button variant="outline" aria-label={`${m.title} 원본 내려받기`} disabled={state.busy} onClick={() => void download()}><Download size={18} />{label}</Button>
      {state.busy && <div className="mt-2 w-44 max-w-full"><Progress label="받는 중이에요" ratio={state.ratio} /></div>}
      {state.error && <p role="alert" className="mt-2 max-w-72 text-caption text-danger">{state.error}</p>}
    </div>
  )
}
