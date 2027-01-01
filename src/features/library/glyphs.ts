/** PDF가 글자를 실제로 그린 자리를 구하는 규칙. 화면과 PDF.js를 모른다. */

type Matrix = ArrayLike<number>
/** 그린 글자 하나. 자리는 쪽의 좌표이고 end는 글자가 끝나는 곳이다. */
export interface Glyph { text: string; x: number; y: number; endX: number; endY: number }
export interface FontInfo { scale: number; vertical: boolean }
interface Shown { unicode: string; width: number; isSpace: boolean }

const times = (m: Matrix, n: Matrix) => [
  m[0]! * n[0]! + m[2]! * n[1]!, m[1]! * n[0]! + m[3]! * n[1]!,
  m[0]! * n[2]! + m[2]! * n[3]!, m[1]! * n[2]! + m[3]! * n[3]!,
  m[0]! * n[4]! + m[2]! * n[5]! + m[4]!, m[1]! * n[4]! + m[3]! * n[5]! + m[5]!,
]
const identity = [1, 0, 0, 1, 0, 0]

/** PDF.js의 그리기 명령을 따라가며 글자 자리를 모은다. 계산은 PDF.js의 showText와 같다. */
export function readGlyphs(names: string[], args: ArrayLike<unknown>, fontOf: (name: string) => FontInfo): Glyph[] {
  const glyphs: Glyph[] = []
  let now = { page: identity, text: identity as Matrix, x: 0, y: 0, lineX: 0, lineY: 0, leading: 0, rise: 0, letter: 0, word: 0, stretch: 1, size: 0, way: 1, font: null as FontInfo | null }
  const saved: (typeof now)[] = []
  const save = () => saved.push({ ...now })
  const restore = () => { now = saved.pop() ?? now }
  const moveText = (x: number, y: number) => { now.x = now.lineX += x; now.y = now.lineY += y }
  const setFont = (name: string, size: number) => { now.font = fontOf(name); now.size = Math.abs(size); now.way = size < 0 ? -1 : 1 }

  names.forEach((name, i) => {
    const arg = (args[i] ?? []) as never[]
    if (name === 'save' || name === 'beginGroup') save()
    else if (name === 'restore' || name === 'endGroup' || name === 'paintFormXObjectEnd') restore()
    else if (name === 'transform') now.page = times(now.page, arg)
    else if (name === 'paintFormXObjectBegin') { save(); if (arg[0]) now.page = times(now.page, arg[0]) }
    else if (name === 'beginText') { now.text = identity; now.x = now.y = now.lineX = now.lineY = 0 }
    else if (name === 'setTextMatrix') { now.text = arg[0]!; now.x = now.y = now.lineX = now.lineY = 0 }
    else if (name === 'moveText') moveText(arg[0]!, arg[1]!)
    else if (name === 'setLeading') now.leading = -arg[0]!
    else if (name === 'setLeadingMoveText') { now.leading = arg[1]!; moveText(arg[0]!, arg[1]!) }
    else if (name === 'nextLine') moveText(0, now.leading)
    else if (name === 'setCharSpacing') now.letter = arg[0]!
    else if (name === 'setWordSpacing') now.word = arg[0]!
    else if (name === 'setHScale') now.stretch = arg[0]! / 100
    else if (name === 'setTextRise') now.rise = arg[0]!
    else if (name === 'setFont') setFont(arg[0]!, arg[1]!)
    else if (name === 'setGState') for (const [key, value] of arg[0]! as [string, [string, number]][]) { if (key === 'Font') setFont(...value) }
    else if (name === 'showText' && now.font && !now.font.vertical) {
      const at = times(now.page, now.text)
      const stretch = now.stretch * now.way
      const y = now.y + now.rise
      let x = 0
      for (const glyph of arg[0]! as (Shown | number)[]) {
        if (typeof glyph === 'number') { x -= (glyph * now.size) / 1000; continue }
        const width = glyph.width * now.font.scale * now.size
        const start = now.x + x * stretch
        const end = start + width * stretch
        const [a, b, c, d, e, f] = at as [number, number, number, number, number, number]
        if (glyph.unicode.trim()) glyphs.push({ text: glyph.unicode, x: a * start + c * y + e, y: b * start + d * y + f, endX: a * end + c * y + e, endY: b * end + d * y + f })
        x += width + (now.letter + (glyph.isSpace ? now.word : 0)) * now.way
      }
      now.x += x * stretch
    }
  })
  return glyphs
}

export interface Piece { str: string; dir: string; width: number; transform: number[] }
/** 글 조각의 글자마다 앞 글자가 시작한 곳부터 다음 글자가 시작하는 곳까지의 길이. 첫 글자는 조각의 시작부터 잰다. */
export type Advances = { text: string; length: number }[]

/** 이만큼 앞까지만 찾는다. 쪽 밖에 그려 글 조각에는 없는 글자를 건너뛴다. */
const LOOK_AHEAD = 2000
const SPACES = /^\s+/
// 글자 여러 개가 모여 한 글자로 보이는 글은 나누어 놓을 수 없다.
const JOINED = /[\p{M}\u1100-\u11ff\u200d\ua960-\ua97c\ud7b0-\ud7fb]/u

/** 글 조각과 그린 글자를 순서대로 맞춘다. 맞출 수 없는 조각은 null */
export function advancesOf(pieces: Piece[], glyphs: Glyph[]): (Advances | null)[] {
  let from = 0
  return pieces.map(({ str, dir, width, transform }) => {
    const [a, b, , , e, f] = transform as [number, number, number, number, number, number]
    const size = Math.hypot(a, b)
    if (!str.trim() || !size || !width || dir !== 'ltr' || JOINED.test(str)) return null
    const along = (x: number, y: number) => ((x - e) * a + (y - f) * b) / size
    const across = (x: number, y: number) => Math.abs((y - f) * a - (x - e) * b) / size
    const first = str.search(/\S/)
    for (let begin = from; begin < Math.min(glyphs.length, from + LOOK_AHEAD); begin++) {
      const glyph = glyphs[begin]!
      const start = along(glyph.x, glyph.y)
      if (!sameText(str, first, glyph.text) || across(glyph.x, glyph.y) > size / 2 || start < -size / 4 || start > (first ? width : size / 4)) continue
      const found = match(str, width, size, glyphs, begin, along)
      if (!found) continue
      from = found.next
      return found.advances
    }
    return null
  })
}

/** str의 at부터 글자가 같으면 그 길이 */
function sameText(str: string, at: number, text: string) {
  if (str.startsWith(text, at)) return text.length
  const plain = text.normalize('NFKC')
  return plain && str.startsWith(plain, at) ? plain.length : 0
}

function match(str: string, width: number, size: number, glyphs: Glyph[], begin: number, along: (x: number, y: number) => number) {
  const advances: Advances = []
  let next = begin
  let reached = 0
  for (let at = 0; at < str.length;) {
    const gap = str.slice(at).match(SPACES)?.[0] ?? ''
    at += gap.length
    const glyph = at < str.length ? glyphs[next] : undefined
    if (at < str.length && !glyph) return null
    const start = glyph ? along(glyph.x, glyph.y) : width
    // 글자가 뒤로 가거나 조각을 벗어나면 다른 글이다.
    if (start < reached - size || start > width + size) return null
    const length = Math.max(start - reached, 0)
    if (gap) for (const text of gap) advances.push({ text, length: length / gap.length })
    else if (advances.length) advances.at(-1)!.length += start - reached
    if (!glyph) break
    const count = sameText(str, at, glyph.text)
    if (!count) return null
    const end = along(glyph.endX, glyph.endY)
    const letters = Array.from(str.slice(at, at + count))
    for (const text of letters) advances.push({ text, length: (end - start) / letters.length })
    reached = end
    at += count
    next++
  }
  return { advances, next }
}

/** 화면 글꼴의 폭과 다른 만큼 자간을 준 글 토막. 단위는 em이다. */
export interface Run { text: string; spacing: number }
const DRIFT = 0.05

/** 글자가 실제 자리에서 DRIFT보다 벗어나지 않게 글을 나눈다. 그대로 두어도 맞으면 null */
export function runsOf(advances: Advances, em: number, widthOf: (text: string) => number): Run[] | null {
  const runs: { text: string; count: number; total: number }[] = []
  let first = 0
  let drift = 0
  let whole = 0
  let worst = 0
  for (const { text, length } of advances) {
    const extra = length / em - widthOf(text)
    whole += extra
    worst = Math.max(worst, Math.abs(whole))
    drift += extra - first
    const run = runs.at(-1)
    if (run && Math.abs(drift) <= DRIFT) { run.text += text; run.count++; run.total += extra }
    else { runs.push({ text, count: 1, total: extra }); first = extra; drift = 0 }
  }
  return worst <= DRIFT ? null : runs.map(({ text, count, total }) => ({ text, spacing: total / count }))
}
