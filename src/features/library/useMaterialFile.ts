import { useEffect, useState } from 'react'
import { repository } from '@/data'
import { FileError } from '@/data/fileRules'
import type { Material } from '@/data/types'
import { fileKey } from './usePdfPages'

interface State { file?: Blob; error?: FileError; ratio?: number }

/** 자료의 파일을 받는다. 다른 파일로 바뀌면 다시 받고, 화면을 떠나면 멈춘다. */
export function useMaterialFile({ id, content }: Material) {
  const [state, setState] = useState<State>({})
  const [attempt, setAttempt] = useState(0)
  const source = fileKey(content)
  useEffect(() => {
    const controller = new AbortController()
    setState({})
    repository.getMaterialFile({ id, content: JSON.parse(source) }, {
      signal: controller.signal,
      onProgress: (ratio) => { if (!controller.signal.aborted) setState({ ratio }) },
    }).then(
      (file) => { if (!controller.signal.aborted) setState({ file }) },
      (error: unknown) => { if (!controller.signal.aborted) setState({ error: error instanceof FileError ? error : new FileError('open', 'unknown') }) },
    )
    return () => controller.abort()
  }, [id, source, attempt])
  return { ...state, retry: () => setAttempt((n) => n + 1) }
}
