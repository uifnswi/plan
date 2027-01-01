import { TextLayer, type PageViewport, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'

export interface PageLayer { page: number; root: HTMLElement; spans: HTMLElement[] }

/** 쪽의 글자를 그린 자리에 맞춰 놓는다. 크기는 --total-scale-factor를 따라 바뀌므로 확대해도 다시 만들지 않는다. */
export async function buildTextLayer(page: PDFPageProxy, viewport: PageViewport): Promise<PageLayer> {
  const root = document.createElement('div')
  root.className = 'pdf-text'
  const layer = new TextLayer({ textContentSource: await page.getTextContent(), container: root, viewport })
  await layer.render()
  const end = document.createElement('div')
  end.className = 'pdf-text-end'
  root.append(end)
  return { page: page.pageNumber, root, spans: layer.textDivs }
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
    if (edge.nodeType === Node.TEXT_NODE) edge = edge.parentNode
    if (!fromStart && range.endOffset === 0) {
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
      const text = spans[item]?.firstChild
      const length = text?.nodeValue?.length ?? 0
      if (!text || from >= length) continue
      range.setStart(text, from)
      range.setEnd(text, Math.min(to, length))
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
