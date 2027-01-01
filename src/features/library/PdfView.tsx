import { ChevronLeft, ChevronRight, Minus, Plus, Search } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Button } from '@/components/Button'
import { openPdf, pdfFailure } from './pdf'
import './pdf.css'
import { PdfSearchBar } from './PdfSearchBar'
import { findIn } from './pdfText'
import { boxesOf, buildTextLayer, steadySelection, type Box, type PageLayer } from './textLayer'
import { usePdfSearch } from './usePdfSearch'

const zooms = [1, 1.5, 2, 3]
/** 휴대전화 브라우저가 그릴 수 있는 캔버스 크기의 한계 */
const MAX_PIXELS = 16_000_000

interface Props {
  file: Blob
  title: string
  startPage: number
  /** 쪽을 넘길 때마다 알린다. 진도와는 별개다. */
  onPage: (page: number) => void
  /** 보고 있는 쪽을 진도로 저장한다. 쪽으로 세는 자료가 아니면 없다. */
  onSavePage?: (page: number) => void
  /** 파일을 열어 알게 된 실제 쪽수 */
  onPages: (pages: number) => void
  /** 이보다 앞쪽을 복습할 때는 진도를 되돌리지 않는다. */
  savedPage: number
}

export function PdfView({ file, title, startPage, onPage, onSavePage, onPages, savedPage }: Props) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(startPage)
  const [zoom, setZoom] = useState(0)
  const [width, setWidth] = useState(0)
  const frame = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const textHost = useRef<HTMLDivElement>(null)
  const toolbar = useRef<HTMLDivElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  /** 그려진 쪽의 크기. unit은 글자 자리를 재는 PDF의 폭이다. */
  const [paper, setPaper] = useState<{ width: number; height: number; unit: number } | null>(null)
  const [layer, setLayer] = useState<PageLayer | null>(null)
  /** 어느 쪽에서 무엇을 찾은 자리인지 함께 둔다. 쪽이나 찾는 말이 바뀌면 쓰지 않는다. */
  const [marks, setMarks] = useState<{ layer: PageLayer; find: RegExp; boxes: Box[] } | null>(null)
  /** 글자까지 놓인 쪽. 확대할 때는 다시 놓지 않는다. */
  const shown = useRef<{ pdf: PDFDocumentProxy; page: number } | null>(null)
  /** 고른 결과로 화면을 옮겨야 하는지 */
  const reveal = useRef(false)
  const count = pdf?.numPages ?? 0
  const report = useRef(onPages)
  useEffect(() => { report.current = onPages })

  useEffect(() => {
    let stopped = false
    let stop = () => {}
    void openPdf(file).then(async (task) => {
      stop = () => void task.destroy()
      if (stopped) return stop()
      const doc = await task.promise
      if (stopped) return
      setPage((p) => (p <= doc.numPages ? p : 1))
      setPdf(doc)
      report.current(doc.numPages)
    }).catch((e: unknown) => {
      if (stopped) return
      setError(pdfFailure(e) === 'password' ? '암호가 걸린 PDF예요. 암호를 푼 파일로 바꿔 주세요.'
        : pdfFailure(e) === 'broken' ? '파일은 받았지만 PDF가 손상돼 열 수 없어요. 원본을 확인하고 자료 수정에서 다시 넣어 주세요.'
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
      canvas.className = 'block size-full'
      const task = p.render({ canvas, viewport })
      stop = () => task.cancel()
      await task.promise
      if (stopped) return
      sheet.current?.replaceChildren(canvas)
      const { pageWidth, pageHeight } = natural.rawDims as { pageWidth: number; pageHeight: number }
      setPaper({ width: natural.width, height: natural.height, unit: natural.rotation % 180 ? pageHeight : pageWidth })
      if (shown.current?.page === page && shown.current.pdf === pdf) return
      shown.current = null
      textHost.current?.replaceChildren()
      setLayer(null)
      // 글자를 읽지 못해도 쪽은 볼 수 있다.
      const next = await buildTextLayer(p, viewport).catch(() => null)
      if (stopped || !next) return
      shown.current = { pdf, page }
      textHost.current?.replaceChildren(next.root)
      setLayer(next)
    }).catch(() => { if (!stopped) setError('이 쪽을 그리지 못했어요. 다른 쪽으로 넘겨 보세요.') })
    return () => { stopped = true; stop() }
  }, [pdf, page, width, zoom])

  const show = (next: number) => {
    setError(null)
    setPage(next)
    if (next !== page) onPage(next)
  }
  const turn = (next: number) => {
    show(next)
    if (frame.current) frame.current.scrollLeft = 0
    window.scrollTo(0, 0)
  }
  // 찾아서 옮겨 간 쪽도 보던 쪽으로만 남는다. 진도는 onSavePage로만 바뀐다.
  const search = usePdfSearch(pdf, page, (to) => {
    reveal.current = true
    // 맨 위로 올렸다가 다시 내리지 않는다. 새 쪽에서 결과가 보이지 않을 때만 옮긴다.
    if (to !== page) show(to)
  })
  const go = (to: number) => {
    if (!count) return
    const next = Math.min(Math.max(to, 1), count)
    turn(next)
    search.turned(next)
  }
  const changeZoom = (next: number) => {
    reveal.current = Boolean(boxes?.length)
    setZoom(next)
  }
  const openSearch = () => {
    search.show()
    searchInput.current?.focus()
    searchInput.current?.select()
  }
  const closeSearch = () => {
    search.hide()
    searchButton.current?.focus()
  }

  useEffect(() => (layer ? steadySelection(layer) : undefined), [layer])

  const text = layer?.page === page ? search.textOf(page) : undefined
  const { find, hit } = search
  useLayoutEffect(() => {
    setMarks(layer && text && find ? { layer, find, boxes: boxesOf(layer, findIn(text, find)) } : null)
  }, [layer, text, find])
  const boxes = marks && layer?.page === page && marks.layer === layer && marks.find === find ? marks.boxes : null

  // 고른 결과가 보이지 않으면 도구 모음 아래로 옮긴다. 휴대전화에서는 자판이 가리는 곳도 뺀다.
  useEffect(() => {
    if (!reveal.current || hit.page !== page || hit.index < 0) return
    const mark = frame.current?.querySelector('.pdf-hit-now')?.getBoundingClientRect()
    if (!mark || !frame.current) return
    reveal.current = false
    const top = toolbar.current?.getBoundingClientRect().bottom ?? 0
    const bottom = (window.visualViewport?.height ?? window.innerHeight) - 16
    // 이미 보이면 두고, 아니면 앞뒤 글이 함께 보일 만큼만 옮긴다.
    const around = (bottom - top) / 4
    if (mark.top < top + 8) window.scrollBy(0, mark.top - top - around)
    else if (mark.bottom > bottom) window.scrollBy(0, mark.bottom - bottom + around)
    const view = frame.current.getBoundingClientRect()
    if (mark.left < view.left || mark.right > view.right) frame.current.scrollLeft += mark.left - view.left - view.width / 4
  }, [boxes, hit, page, zoom])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 한글 입력 상태에서는 key가 'ㄹ'이라 자판의 위치로 본다.
      if (pdf && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key.toLowerCase() === 'f' || (e.code === 'KeyF' && !/^[a-z]$/i.test(e.key)))) {
        e.preventDefault()
        openSearch()
        return
      }
      if ((e.target as HTMLElement).closest('input, select, textarea') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key === 'ArrowLeft') go(page - 1)
      if (e.key === 'ArrowRight') go(page + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div>
      <div ref={toolbar} className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-ink bg-paper py-2">
        <div className="flex items-center">
          <Button variant="quiet" size="icon" aria-label="이전 쪽" disabled={page <= 1} onClick={() => go(page - 1)}><ChevronLeft size={22} /></Button>
          <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); go(Number(new FormData(e.currentTarget).get('page')) || page) }}>
            <input key={page} name="page" aria-label="쪽 번호" inputMode="numeric" defaultValue={page} className="h-11 w-14 rounded-xl border border-ink/35 bg-white text-center font-semibold" />
            <span className="text-muted">/ {count || '…'}</span>
          </form>
          <Button variant="quiet" size="icon" aria-label="다음 쪽" disabled={!count || page >= count} onClick={() => go(page + 1)}><ChevronRight size={22} /></Button>
        </div>
        <div className="flex items-center">
          <Button ref={searchButton} variant="quiet" size="icon" aria-label="본문 검색" aria-expanded={search.open} disabled={!pdf} onClick={() => (search.open ? closeSearch() : openSearch())}><Search size={19} /></Button>
          <Button variant="quiet" size="icon" aria-label="작게" disabled={zoom === 0} onClick={() => changeZoom(zoom - 1)}><Minus size={19} /></Button>
          <Button variant="quiet" size="icon" aria-label="크게" disabled={zoom === zooms.length - 1} onClick={() => changeZoom(zoom + 1)}><Plus size={19} /></Button>
        </div>
        {onSavePage && count > 0 && (
          <Button className={search.open ? 'max-sm:hidden' : 'max-sm:w-full'} disabled={page <= savedPage} onClick={() => onSavePage(page)}>{page <= savedPage ? `${savedPage}쪽까지 저장됨` : `${page}쪽까지 공부했어요`}</Button>
        )}
        {search.open && <PdfSearchBar search={search} input={searchInput} onClose={closeSearch} />}
      </div>
      {error && <p role="alert" className="py-10 text-item">{error}</p>}
      {!pdf && !error && <p className="py-10 text-muted">PDF를 여는 중이에요</p>}
      <div ref={frame} className={`mt-4 overflow-x-auto ${error ? 'hidden' : ''}`} tabIndex={zoom ? 0 : undefined}>
        {/* 글자와 강조는 쪽의 크기를 따르므로 그림을 다시 그리는 동안에도 어긋나지 않는다. */}
        <div className="relative isolate bg-white" style={paper ? { width: width * zooms[zoom]!, aspectRatio: `${paper.width} / ${paper.height}`, '--total-scale-factor': (width * zooms[zoom]!) / paper.unit } as CSSProperties : undefined}>
          <div ref={sheet} role="img" aria-label={`${title} ${page}쪽`} className="absolute inset-0 select-none" />
          <div aria-hidden className="pointer-events-none absolute inset-0">
            {boxes?.map(({ match, left, top, width: w, height }, i) => (
              <span key={i} className={`pdf-hit ${hit.page === page && hit.index === match ? 'pdf-hit-now' : ''}`} style={{ left: `${left}%`, top: `${top}%`, width: `${w}%`, height: `${height}%` }} />
            ))}
          </div>
          <div ref={textHost} className="absolute inset-0" />
        </div>
      </div>
    </div>
  )
}
