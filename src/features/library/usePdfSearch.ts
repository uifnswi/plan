import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { useEffect, useMemo, useRef, useState } from 'react'
import { countIn, isBlank, orderOf, pageText, pattern, step, type Hit, type PageText } from './pdfText'

const TYPING_WAIT = 250
/** 화면이 멈추지 않도록 이만큼 일하면 쉰다. */
const WORK_MS = 8
const REPORT_MS = 120

interface Scan {
  find: RegExp | null
  /** 쪽마다 찾은 개수. 아직 읽지 않은 쪽은 undefined */
  counts: (number | undefined)[]
  read: number
  blank: number
  failed: number
  done: boolean
}

const rest = () => new Promise<void>((resolve) => { setTimeout(resolve) })

/** 한 번 꺼낸 글은 파일을 닫을 때까지 다시 쓴다. */
function textStore(pdf: PDFDocumentProxy) {
  const pages: (PageText | undefined)[] = []
  return {
    get: (page: number) => pages[page - 1],
    async read(page: number) {
      const { items } = await (await pdf.getPage(page)).getTextContent()
      return (pages[page - 1] = pageText(items.filter((item) => 'str' in item)))
    },
  }
}

/** 본문 검색. 창을 연 다음에만 글을 읽고, 보던 쪽부터 차례로 찾는다. */
export function usePdfSearch(pdf: PDFDocumentProxy | null, page: number, onMove: (page: number) => void) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [term, setTerm] = useState('')
  const [scan, setScan] = useState<Scan | null>(null)
  const [hit, setHit] = useState<Hit>({ page, index: -1 })
  /** 이동하려는 방향. 찾는 중이면 결과가 나올 때까지 남는다. */
  const [want, setWant] = useState<0 | 1 | -1>(0)
  const store = useMemo(() => pdf && textStore(pdf), [pdf])
  const find = useMemo(() => pattern(term), [term])
  /** 입력하는 동안에는 화면이 옮겨 가도 여기부터 다시 찾는다. */
  const anchor = useRef(page)
  /** 이전·다음을 눌러 옮겼는지. 입력하는 동안 저절로 옮긴 것과 구분한다. */
  const chosen = useRef(false)
  const move = useRef(onMove)
  useEffect(() => { move.current = onMove })

  const search = (next: string) => {
    if (next === term) return
    chosen.current = false
    setTerm(next)
    setHit({ page: anchor.current, index: -1 })
    setWant(pattern(next) ? 1 : 0)
  }
  const latest = useRef(search)
  useEffect(() => { latest.current = search })
  useEffect(() => {
    const timer = setTimeout(() => latest.current(query), TYPING_WAIT)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(() => {
    if (!pdf || !store || !open) return
    let stopped = false
    const total = pdf.numPages
    const first = Math.min(anchor.current, total)
    const now: Scan = { find, counts: Array<number | undefined>(total).fill(undefined), read: 0, blank: 0, failed: 0, done: false }
    const report = () => setScan({ ...now, counts: now.counts.slice() })
    void (async () => {
      let found = false
      let rested = performance.now()
      let reported = rested
      report()
      for (let i = 0; i < total; i++) {
        const at = ((first - 1 + i) % total) + 1
        let text = store.get(at)
        if (!text) {
          try { text = await store.read(at) } catch { now.failed++ }
          if (stopped) return
        }
        const count = text && find ? countIn(text, find) : 0
        now.counts[at - 1] = count
        now.read++
        if (text && isBlank(text)) now.blank++
        const time = performance.now()
        // 첫 결과는 바로 보여 준다.
        if ((count && !found) || time - reported > REPORT_MS) { report(); reported = time }
        found ||= count > 0
        if (time - rested > WORK_MS) {
          await rest()
          if (stopped) return
          rested = performance.now()
        }
      }
      now.done = true
      report()
    })()
    return () => { stopped = true }
  }, [pdf, store, open, find])

  const current = scan?.find === find ? scan : null
  useEffect(() => {
    if (!want || !current) return
    const next = step(current.counts, hit, want)
    if (next === undefined) return
    setWant(0)
    if (!next) return
    setHit(next)
    if (chosen.current) anchor.current = next.page
    move.current(next.page)
  }, [want, current, hit])

  const total = current?.counts.reduce<number>((sum, count) => sum + (count ?? 0), 0) ?? 0
  return {
    open, query, setQuery, find: open ? find : null, hit, total, pages: pdf?.numPages ?? 0,
    scan: current,
    order: current?.done && hit.index >= 0 ? orderOf(current.counts, hit) : 0,
    /** 이 쪽의 글. 아직 찾지 않은 쪽이면 없다. */
    textOf: (at: number) => (current?.counts[at - 1] ? store?.get(at) : undefined),
    show() { if (!open) { anchor.current = page; setHit({ page, index: -1 }); setOpen(true) } },
    hide() { setOpen(false); setWant(0) },
    /** 사용자가 직접 쪽을 넘겼다. 다음 결과는 그 쪽부터 센다. */
    turned(to: number) { anchor.current = to; setHit({ page: to, index: -1 }); setWant(0) },
    go(way: 1 | -1) {
      if (query !== term) return search(query)
      if (!find) return
      chosen.current = true
      setWant(way)
    },
  }
}
export type PdfSearch = ReturnType<typeof usePdfSearch>
