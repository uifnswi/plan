/** PDF에서 꺼낸 글을 찾기 좋게 바꾸고 찾는 규칙. 화면과 PDF.js를 모른다. */

/** 한 쪽의 글. 글 조각(item)은 텍스트 레이어의 칸 하나와 순서가 같다. */
export interface PageText {
  folded: string
  /** folded의 각 글자가 원래 글의 어디에서 왔는지. 자리가 모두 같으면 null */
  at: Uint32Array | null
  /** 글 조각마다 원래 글에서 시작하는 자리. 마지막 값은 글의 길이 */
  items: Uint32Array
}
/** 고른 결과. index가 -1이면 그 쪽에서 아직 고르지 않았다. */
export interface Hit { page: number; index: number }

const same: [RegExp, string][] = [[/[‘’‚‛]/g, "'"], [/[“”„‟]/g, '"'], [/[‐‑‒–—−]/g, '-'], [/[·・ㆍ‧∙•]/g, '·']]
const INVISIBLE = /[\0\u00ad\u200b-\u200d\u2060\ufeff]/g
// 맥에서 만든 PDF는 한글을 자모로 나눠 담기도 한다. 한 글자가 되는 자모는 함께 묶는다.
const CLUSTER = /[\u1100-\u115f\ua960-\ua97c][\u1160-\u11a7\ud7b0-\ud7c6]*[\u11a8-\u11ff\ud7cb-\ud7fb]*|[\uac00-\ud7a3][\u11a8-\u11ff]*|\P{M}\p{M}*|\p{M}+/gu

const lower = (text: string) => text.normalize('NFKC').toLowerCase().replaceAll('⁄', '/')

/** 대소문자, 전각과 반각, 따옴표와 줄표의 모양 차이를 없앤다. */
export function fold(source: string): Pick<PageText, 'folded' | 'at'> {
  let raw = source
  for (const [shapes, one] of same) raw = raw.replace(shapes, one)
  if (raw.search(INVISIBLE) < 0 && raw.normalize('NFKC') === raw) {
    const folded = lower(raw)
    if (folded.length === raw.length) return { folded, at: null }
  }
  let folded = ''
  const at: number[] = []
  for (const { 0: cluster, index } of raw.matchAll(CLUSTER)) {
    const part = lower(cluster.replace(INVISIBLE, ''))
    for (let i = 0; i < part.length; i++) at.push(index)
    folded += part
  }
  at.push(raw.length)
  return { folded, at: Uint32Array.from(at) }
}

export function pageText(pieces: { str: string; hasEOL: boolean }[]): PageText {
  const items = new Uint32Array(pieces.length + 1)
  let raw = ''
  pieces.forEach(({ str, hasEOL }, i) => {
    items[i] = raw.length
    raw += hasEOL ? `${str}\n` : str
  })
  items[pieces.length] = raw.length
  return { ...fold(raw), items }
}

export const isBlank = (text: PageText) => !text.folded.trim()

const CJK = /[\p{sc=Hangul}\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]/u
const LETTER = /\p{L}/u
/** 줄이 바뀌면서 낱말이 나뉜 곳. 한글은 그냥, 영어는 붙임표를 두고 나뉜다. */
const lineBreak = (a: string, b: string) => CJK.test(a) || CJK.test(b) ? '\\n?' : LETTER.test(a) && LETTER.test(b) ? '(?:-\\n)?' : ''

/** 적은 말을 찾는 식. 찾을 글자가 없으면 null */
export function pattern(query: string): RegExp | null {
  const words = fold(query).folded.trim().replace(/\s+/g, ' ')
  if (!words) return null
  let source = ''
  let before = ' '
  for (const c of words) {
    if (c === ' ') source += '\\s+'
    else source += (before === ' ' ? '' : lineBreak(before, c)) + c.replace(/[\\^$.*+?()[\]{}|/]/, '\\$&')
    before = c
  }
  return new RegExp(source, 'gu')
}

export const countIn = (text: PageText, find: RegExp) => text.folded.match(find)?.length ?? 0

/** 찾은 곳마다, 걸쳐 있는 글 조각과 그 안의 자리 */
export function findIn({ folded, at, items }: PageText, find: RegExp) {
  return Array.from(folded.matchAll(find), ({ 0: text, index }) => {
    let start = index
    let end = index + text.length
    if (at) {
      // 한 글자가 여러 글자로 바뀐 경우(㈜ → (주))에는 원래 글자 전체를 표시한다.
      while (end < at.length - 1 && at[end] === at[end - 1]) end++
      start = at[start]!
      end = at[end]!
    }
    const pieces: { item: number; from: number; to: number }[] = []
    let low = 0
    let high = items.length - 1
    while (low + 1 < high) {
      const middle = (low + high) >> 1
      if (items[middle]! <= start) low = middle
      else high = middle
    }
    for (let item = low; item < items.length - 1 && items[item]! < end; item++) {
      const from = Math.max(start, items[item]!)
      const to = Math.min(end, items[item + 1]!)
      if (from < to) pieces.push({ item, from: from - items[item]!, to: to - items[item]! })
    }
    return pieces
  })
}

/** 앞이나 뒤의 결과. 끝에서는 반대쪽 끝으로 간다. 아직 읽지 않은 쪽에 막히면 undefined, 결과가 없으면 null */
export function step(counts: readonly (number | undefined)[], from: Hit, way: 1 | -1): Hit | null | undefined {
  const here = counts[from.page - 1]
  if (here === undefined) return undefined
  const next = from.index + way
  if (next >= 0 && next < here) return { page: from.page, index: next }
  for (let i = 1; i <= counts.length; i++) {
    const at = (from.page - 1 + way * i + counts.length * 2) % counts.length
    const count = counts[at]
    if (count === undefined) return undefined
    if (count) return { page: at + 1, index: way > 0 ? 0 : count - 1 }
  }
  return null
}

/** 전체에서 몇 번째 결과인지 */
export const orderOf = (counts: readonly (number | undefined)[], { page, index }: Hit) =>
  counts.slice(0, page - 1).reduce<number>((sum, count) => sum + (count ?? 0), index + 1)
