import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'
import { getDocument, GlobalWorkerOptions, InvalidPDFException, PasswordException, version, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/Button'

GlobalWorkerOptions.workerSrc = workerUrl
const assets = `${import.meta.env.BASE_URL}pdfjs/${version}/`
const zooms = [1, 1.5, 2, 3]
/** 휴대전화 브라우저가 그릴 수 있는 캔버스 크기의 한계 */
const MAX_PIXELS = 16_000_000

interface Props {
  file: Blob
  title: string
  startPage: number
  /** 보고 있는 쪽을 진도로 저장한다. 쪽으로 세는 자료가 아니면 없다. */
  onSavePage?: (page: number) => void
  /** 이보다 앞쪽을 복습할 때는 진도를 되돌리지 않는다. */
  savedPage: number
}

export function PdfView({ file, title, startPage, onSavePage, savedPage }: Props) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(startPage)
  const [zoom, setZoom] = useState(0)
  const [width, setWidth] = useState(0)
  const frame = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const count = pdf?.numPages ?? 0

  useEffect(() => {
    let stopped = false
    let stop = () => {}
    void file.arrayBuffer().then(async (data) => {
      if (stopped) return
      const task = getDocument({ data, cMapUrl: `${assets}cmaps/`, cMapPacked: true, standardFontDataUrl: `${assets}standard_fonts/`, wasmUrl: `${assets}wasm/`, iccUrl: `${assets}iccs/` })
      stop = () => void task.destroy()
      const doc = await task.promise
      if (stopped) return
      setPage((p) => (p <= doc.numPages ? p : 1))
      setPdf(doc)
    }).catch((e: unknown) => {
      if (stopped) return
      setError(e instanceof PasswordException ? '암호가 걸린 PDF예요. 암호를 푼 파일로 바꿔 주세요.'
        : e instanceof InvalidPDFException ? '파일은 받았지만 PDF가 손상돼 열 수 없어요. 원본을 확인하고 자료 수정에서 다시 넣어 주세요.'
          : '파일은 받았지만 PDF 보기 도구를 불러오지 못했어요. 새로고침해 주세요.')
    })
    return () => { stopped = true; stop() }
  }, [file])

  useEffect(() => {
    if (!frame.current) return
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.floor(entry.contentRect.width)))
    observer.observe(frame.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!pdf || !width) return
    let stopped = false
    let stop = () => {}
    void pdf.getPage(page).then(async (p) => {
      if (stopped) return
      const natural = p.getViewport({ scale: 1 })
      const cssWidth = width * zooms[zoom]!
      const cssHeight = (cssWidth / natural.width) * natural.height
      const density = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (cssWidth * cssHeight)))
      // 다 그린 다음에 바꿔 끼워 넘길 때 깜빡이지 않는다.
      const canvas = document.createElement('canvas')
      const viewport = p.getViewport({ scale: (cssWidth / natural.width) * density })
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      canvas.style.width = `${cssWidth}px`
      canvas.style.height = `${cssHeight}px`
      const task = p.render({ canvas, viewport })
      stop = () => task.cancel()
      await task.promise
      if (!stopped) sheet.current?.replaceChildren(canvas)
    }).catch(() => { if (!stopped) setError('이 쪽을 그리지 못했어요. 다른 쪽으로 넘겨 보세요.') })
    return () => { stopped = true; stop() }
  }, [pdf, page, width, zoom])

  const go = (to: number) => {
    if (!count) return
    setError(null)
    setPage(Math.min(Math.max(to, 1), count))
    if (frame.current) frame.current.scrollLeft = 0
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, select, textarea') || e.altKey || e.ctrlKey || e.metaKey) return
      if (e.key === 'ArrowLeft') go(page - 1)
      if (e.key === 'ArrowRight') go(page + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div>
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-ink bg-paper py-2">
        <div className="flex items-center">
          <Button variant="quiet" size="icon" aria-label="이전 쪽" disabled={page <= 1} onClick={() => go(page - 1)}><ChevronLeft size={22} /></Button>
          <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); go(Number(new FormData(e.currentTarget).get('page')) || page) }}>
            <input key={page} name="page" aria-label="쪽 번호" inputMode="numeric" defaultValue={page} className="h-11 w-14 rounded-xl border border-ink/35 bg-white text-center font-semibold" />
            <span className="text-muted">/ {count || '…'}</span>
          </form>
          <Button variant="quiet" size="icon" aria-label="다음 쪽" disabled={!count || page >= count} onClick={() => go(page + 1)}><ChevronRight size={22} /></Button>
        </div>
        <div className="flex items-center">
          <Button variant="quiet" size="icon" aria-label="작게" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}><Minus size={19} /></Button>
          <Button variant="quiet" size="icon" aria-label="크게" disabled={zoom === zooms.length - 1} onClick={() => setZoom(zoom + 1)}><Plus size={19} /></Button>
        </div>
        {onSavePage && count > 0 && (
          <Button className="max-sm:w-full" disabled={page <= savedPage} onClick={() => onSavePage(page)}>{page <= savedPage ? `${savedPage}쪽까지 저장됨` : `${page}쪽까지 공부했어요`}</Button>
        )}
      </div>
      {error && <p role="alert" className="py-10 text-item">{error}</p>}
      {!pdf && !error && <p className="py-10 text-muted">PDF를 여는 중이에요</p>}
      <div ref={frame} className={`mt-4 overflow-x-auto ${error ? 'hidden' : ''}`} tabIndex={zoom ? 0 : undefined}>
        <div ref={sheet} role="img" aria-label={`${title} ${page}쪽`} className="w-max bg-white" />
      </div>
    </div>
  )
}
