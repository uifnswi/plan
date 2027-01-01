import { AnnotationMode, OPS, TextLayer, type PageViewport, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { advancesOf, readGlyphs, runsOf } from './glyphs'

export interface PageLayer { page: number; root: HTMLElement; spans: HTMLElement[] }

/** 쪽의 글자를 그린 자리에 맞춰 놓는다. 크기는 --total-scale-factor를 따라 바뀌므로 확대해도 다시 만들지 않는다. */
export async function buildTextLayer(page: PDFPageProxy, viewport: PageViewport): Promise<PageLayer> {
  const root = document.createElement('div')
  root.className = 'pdf-text'
  const content = await page.getTextContent()
  // 글자 자리를 읽지 못하면 줄의 양 끝만 맞춘다.
  const drawing = content.items.length ? await page.getOperatorList({ annotationMode: AnnotationMode.DISABLE }).catch(() => null) : null
  const layer = new TextLayer({ textContentSource: content, container: root, viewport })
  await layer.render()
  if (drawing) {
    try { fitLetters(page, content, drawing, layer.textDivs) } catch { /* 줄의 양 끝은 이미 맞아 있다. */ }
  }
  const end = document.createElement('div')
  end.className = 'pdf-text-end'
  root.append(end)
  return { page: page.pageNumber, root, spans: layer.textDivs }
}

const opNames = Object.fromEntries(Object.entries(OPS).map(([name, code]) => [code, name]))
/** 글꼴과 언어마다 잰 글자 폭(em) */
const widths = new Map<string, Map<string, number>>()

/** 글자 폭을 텍스트 레이어와 같은 설정(글꼴, 언어)으로 놓고 잰다. */
function measure(wanted: Map<string, Set<string>>, lang: string) {
  const host = document.createElement('div')
  host.className = 'pdf-text'
  host.ariaHidden = 'true'
  if (lang) host.lang = lang
  host.style.cssText = 'position:fixed;inset:0 auto auto 0;width:0;height:0;visibility:hidden;white-space:pre;font-size:100px'
  const rows = [...wanted].flatMap(([family, texts]) => [...texts].map((text) => {
    const box = document.createElement('i')
    box.style.cssText = 'position:absolute'
    box.style.fontFamily = family
    box.textContent = text
    return { family, text, box }
  }))
  host.append(...rows.map(({ box }) => box))
  document.body.append(host)
  for (const { family, text, box } of rows) {
    const key = `${lang} ${family}`
    if (!widths.has(key)) widths.set(key, new Map())
    widths.get(key)!.set(text, box.getBoundingClientRect().width / 100)
  }
  host.remove()
}

/** 화면의 대체 글꼴은 글자마다 폭이 달라 긴 줄의 가운데가 밀린다. 자간을 조절해 그린 자리에 맞춘다. */
function fitLetters(page: PDFPageProxy, content: Awaited<ReturnType<PDFPageProxy['getTextContent']>>, drawing: Awaited<ReturnType<PDFPageProxy['getOperatorList']>>, spans: HTMLElement[]) {
  const glyphs = readGlyphs(drawing.fnArray.map((code) => opNames[code] ?? ''), drawing.argsArray, (name) => {
    const font = page.commonObjs.get(name) as { fontMatrix?: number[]; vertical?: boolean }
    return { scale: font.fontMatrix?.[0] ?? 0.001, vertical: Boolean(font.vertical) }
  })
  const pieces = content.items.filter((item) => 'str' in item)
  const lang = spans[0]?.parentElement?.lang ?? ''
  const fits = advancesOf(pieces, glyphs).flatMap((advances, i) => {
    const span = spans[i]
    const em = parseFloat(span?.style.getPropertyValue('--font-height') ?? '') * (Number(span?.style.getPropertyValue('--scale-x')) || 1)
    return advances && span && em && span.textContent === pieces[i]!.str ? [{ advances, span, em, family: span.style.fontFamily }] : []
  })
  const wanted = new Map<string, Set<string>>()
  for (const { advances, family } of fits) {
    const known = widths.get(`${lang} ${family}`)
    if (!wanted.has(family)) wanted.set(family, new Set())
    for (const { text } of advances) if (!known?.has(text)) wanted.get(family)!.add(text)
  }
  if ([...wanted.values()].some((texts) => texts.size)) measure(wanted, lang)
  for (const { advances, span, em, family } of fits) {
    const known = widths.get(`${lang} ${family}`)!
    const runs = runsOf(advances, em, (text) => known.get(text)!)
    if (!runs) continue
    span.replaceChildren(...runs.map(({ text, spacing }) => {
      const run = document.createElement('i')
      run.textContent = text
      run.style.letterSpacing = `${spacing.toFixed(4)}em`
      return run
    }))
  }
}

/** 글 조각에서 at번째 글자가 든 곳. 끝을 찾을 때는 앞 토막의 끝을 고른다. */
function placeIn(span: HTMLElement, at: number, end = false): [Node, number] | null {
  let left = at
  for (const child of span.childNodes) {
    const text = child.nodeType === Node.TEXT_NODE ? child : child.firstChild
    const length = text?.nodeValue?.length ?? 0
    if (text && (left < length || (end && left === length))) return [text, left]
    left -= length
  }
  return null
}

/**
 * 글 사이의 빈 곳으로 끌면 브라우저가 쪽 끝까지 선택한다. 선택이 끝나는 글자 바로 뒤에 선택되지 않는 판을 두어 막는다.
 * PDF.js 보기 화면(Apache-2.0)의 방법을 따랐다.
 */
export function steadySelection({ root }: PageLayer) {
  const end = root.querySelector<HTMLElement>('.pdf-text-end')!
  const events = new AbortController()
  const { signal } = events
  let before: Range | null = null
  let down = false
  const reset = () => {
    root.append(end)
    end.style.userSelect = ''
    root.classList.remove('selecting')
    before = null
  }
  const release = () => { if (down) { down = false; reset() } }
  root.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.button === 0) { down = true; root.classList.add('selecting') } }, { signal })
  window.addEventListener('pointerup', release, { signal })
  window.addEventListener('pointercancel', release, { signal })
  window.addEventListener('blur', release, { signal })
  document.addEventListener('selectionchange', () => {
    const selection = document.getSelection()
    if (!down || !selection?.rangeCount) return
    const range = selection.getRangeAt(0)
    if (!range.intersectsNode(root)) return
    const fromStart = before && (range.compareBoundaryPoints(Range.END_TO_END, before) === 0 || range.compareBoundaryPoints(Range.START_TO_END, before) === 0)
    let edge: Node | null = fromStart ? range.startContainer : range.endContainer
    // 글 조각 안의 토막에서 조각까지 올라간다.
    let atStart = range.endOffset === 0
    while (edge && edge !== root && edge.parentNode !== root) {
      if (edge.previousSibling) atStart = false
      edge = edge.parentNode
    }
    if (!fromStart && atStart) {
      do edge = edge?.previousSibling ?? null
      while (edge && !edge.childNodes.length)
    }
    if (edge?.parentNode === root) {
      end.style.userSelect = 'text'
      root.insertBefore(end, fromStart ? edge : edge.nextSibling)
    }
    before = range.cloneRange()
  }, { signal })
  return () => events.abort()
}

export interface Box { left: number; top: number; width: number; height: number; match: number }

/** 찾은 글자의 자리. 쪽에 대한 비율이라 확대해도 맞는다. */
export function boxesOf({ root, spans }: PageLayer, matches: { item: number; from: number; to: number }[][]): Box[] {
  const sheet = root.parentElement!.getBoundingClientRect()
  const range = document.createRange()
  if (!sheet.width) return []
  return matches.flatMap((pieces, match) => {
    const lines: { left: number; top: number; right: number; bottom: number }[] = []
    for (const { item, from, to } of pieces) {
      const span = spans[item]
      const length = span?.textContent.length ?? 0
      const start = span && placeIn(span, from)
      const end = span && placeIn(span, Math.min(to, length), true)
      if (!start || !end) continue
      range.setStart(...start)
      range.setEnd(...end)
      const { left, top, right, bottom, width, height } = range.getBoundingClientRect()
      if (!width) continue
      // 한 줄에서 이어지는 조각은 하나로 표시한다.
      const last = lines.at(-1)
      if (last && Math.min(bottom, last.bottom) - Math.max(top, last.top) > height / 2 && left > last.left && left - last.right < height) {
        last.right = Math.max(right, last.right)
        last.top = Math.min(top, last.top)
        last.bottom = Math.max(bottom, last.bottom)
      } else lines.push({ left, top, right, bottom })
    }
    return lines.map(({ left, top, right, bottom }) => ({
      match, left: ((left - sheet.left) / sheet.width) * 100, top: ((top - sheet.top) / sheet.height) * 100,
      width: ((right - left) / sheet.width) * 100, height: ((bottom - top) / sheet.height) * 100,
    }))
  })
}
