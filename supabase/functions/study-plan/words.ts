/**
 * 사용자가 적은 말에서 날짜, 시간, 비율을 읽는다. 네트워크와 데이터베이스를 쓰지 않는다.
 *
 * 날짜는 AI가 계산하지 않는다. 여기에서 찾은 기간에 번호를 붙여 보내고, AI는 어느 것인지만 고른다.
 * 오늘은 한국 시간으로 정하고, 한 주는 월요일부터 일요일까지다.
 */
import { addDays, weekday, weekOf } from './plan.ts'

export const seoulToday = (now = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)

export interface Period {
  words: string
  from: string
  to: string
  /** 시작만 말했다. to는 프로젝트의 마지막 날이다. */
  open?: true
  /** 끝만 말했다. from은 오늘이다. */
  until?: true
  /** 기간 안에서 이 요일만. 0은 일요일 */
  weekdays?: number[]
  /** "내일 말고"처럼 빼 달라고 한 날 */
  not?: true
}
export interface DateContext {
  today: string
  /** 프로젝트의 마지막 날 */
  end: string
  exams: { name: string; date: string }[]
  /** 앞선 대화에서 마지막으로 말한 기간. "그날", "그다음 날"에 쓴다. */
  last?: { from: string; to: string } | null
}

const COUNT: Record<string, number> = { 한: 1, 두: 2, 세: 3, 석: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10 }
const NATIVE: Record<string, number> = { 하루: 1, 이틀: 2, 사흘: 3, 나흘: 4, 닷새: 5, 엿새: 6, 열흘: 10, 보름: 15, 일주일: 7, 이주일: 14 }
const NUM = String.raw`(?:\d{1,3}|한|두|세|석|네|다섯|여섯|일곱|여덟|아홉|열)`
const LENGTH = String.raw`(?:${NUM}\s*(?:일|주일|주|개월|달)|${Object.keys(NATIVE).join('|')})`
const DAYS = '월화수목금토일'
const dayIndex = (c: string) => (DAYS.indexOf(c) + 1) % 7
const count = (x: string) => COUNT[x] ?? Number(x)
interface Length { days: number; months: number }
const lengthOf = (text: string): Length => {
  const plain = text.replace(/\s/g, '')
  if (NATIVE[plain]) return { days: NATIVE[plain]!, months: 0 }
  const [, n, unit] = /^(\d+|[가-힣]+?)(일|주일|주|개월|달)$/.exec(plain)!
  return unit === '일' ? { days: count(n!), months: 0 } : unit!.startsWith('주') ? { days: count(n!) * 7, months: 0 } : { days: 0, months: count(n!) }
}
const pad = (n: number) => String(n).padStart(2, '0')
const lastOf = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()
const makeDate = (year: number, month: number, day: number) => (month >= 1 && month <= 12 && day >= 1 && day <= lastOf(year, month) ? `${year}-${pad(month)}-${pad(day)}` : null)
/** 달을 더한다. 그 달에 없는 날이면 마지막 날로 맞춘다. */
export const addMonths = (day: string, n: number) => {
  const first = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + n, 1))
  const [year, month] = [first.getUTCFullYear(), first.getUTCMonth() + 1]
  return `${year}-${pad(month)}-${pad(Math.min(Number(day.slice(8)), lastOf(year, month)))}`
}
const plus = (day: string, l: Length) => addDays(l.months ? addMonths(day, l.months) : day, l.days)

// ───────── 미뤄지거나 당겨진 기간 ─────────

export interface Shift { days: number; months: number }
const SHIFT = new RegExp(String.raw`(${LENGTH})\s*(?:정도|쯤)?\s*(?:더\s*)?(?:뒤로|늦게|앞으로|먼저)?\s*(?:더\s*)?(미뤄|미루|미뤘|밀려|밀렸|밀리|연기|늦춰|늦추|늦어|당겨|당기|앞당|빨라)`, 'g')
export const readShifts = (text: string): Shift[] => [...text.matchAll(SHIFT)].map((m) => {
  const sign = /당|빨라/.test(m[2]!) ? -1 : 1
  const l = lengthOf(m[1]!)
  return { days: l.days * sign || 0, months: l.months * sign || 0 }
})
export const shifted = (day: string, s: Shift) => addDays(s.months ? addMonths(day, s.months) : day, s.days)

// ───────── 날짜 ─────────

interface Found { from: string; to: string; weekdays?: number[]; repeats?: boolean }
interface Token {
  start: number
  end: number
  /** 길이만 말한 것. 앞에 시작하는 날이 있어야 정해진다. */
  length?: Length
  /** "동안"처럼 기간임이 분명하다. */
  marked?: boolean
  /** after가 있으면 그날이나 그 뒤에서 찾는다. */
  at: (after?: string) => Found | null
  /** 말 자체에 까지나 부터의 뜻이 있다. */
  until?: boolean
  open?: boolean
  week?: boolean
}
const one = (day: string | null): Found | null => (day ? { from: day, to: day } : null)
const sorted = (list: number[]) => [...new Set(list)].sort()
const LIST = String.raw`[월화수목금토일](?:\s*[,·/]?\s*[월화수목금토일])+(?=요일|에|은|는|만|마다|[\s,.!?]|$)`

/** 한 자리에서 날짜 표현 하나를 읽는다. 긴 표현을 먼저 본다. */
function tokenAt(text: string, i: number, c: DateContext): Token | null {
  const before = text[i - 1] ?? ' '
  const match = (source: string) => { const r = new RegExp(source, 'y'); r.lastIndex = i; return r.exec(text) }
  const token = (m: RegExpExecArray, at: Token['at'], rest: Partial<Token> = {}): Token => ({ start: i, end: i + m[0].length, at, ...rest })
  const { today } = c
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  /** 해를 말하지 않은 날짜. 석 달 넘게 지난 날이면 다음 해로 본다. */
  const dated = (mm: number, dd: number) => { const day = makeDate(year, mm, dd); return day && day < addDays(today, -90) ? makeDate(year + 1, mm, dd) : day }
  let m: RegExpExecArray | null

  if (/\d/.test(text[i]!)) {
    if (/[\d.:/-]/.test(before)) return null
    if ((m = match(String.raw`(\d{4})\s*(?:-|\.|/|년)\s*(\d{1,2})\s*(?:-|\.|/|월)\s*(\d{1,2})일?`))) { const [, y, a, b] = m; return token(m, () => one(makeDate(Number(y), Number(a), Number(b)))) }
    if ((m = match(String.raw`(\d{1,2})월\s*(\d{1,2})일?\s*[~∼～-]\s*(\d{1,2})일`))) {
      const [, a, b, d] = m.map(Number)
      return token(m, () => { const from = dated(a!, b!); const to = from && makeDate(Number(from.slice(0, 4)), a!, d!); return from && to && to >= from ? { from, to } : null })
    }
    if ((m = match(String.raw`(\d{1,2})월\s*(\d{1,2})일`)) || (m = match(String.raw`(\d{1,2})/(\d{1,2})(?![\d/]|\s*(?:쪽|강|문제))`))) { const [, a, b] = m.map(Number); return token(m, () => one(dated(a!, b!))) }
    if ((m = match(String.raw`(\d{1,2})월(?!\s*\d)\s*(초|중순|말)?`))) { const mm = Number(m[1]); const part = m[2]; return token(m, () => (mm >= 1 && mm <= 12 ? partOf(mm < month - 2 ? year + 1 : year, mm, part) : null)) }
  } else if (/[가-힣]/.test(before) && !/[은는이가도와과랑고]/.test(before)) return null

  if ((m = match(String.raw`(${LENGTH})\s*(?:뒤|후|있다가)`))) { const l = lengthOf(m[1]!); return token(m, () => one(plus(today, l))) }
  if ((m = match(String.raw`(${LENGTH})\s*(?:안에|안으로|이내에?|내에|내로)`))) { const l = lengthOf(m[1]!); return token(m, () => ({ from: today, to: plus(today, l) }), { until: true }) }
  // "일주일 전부터"는 무엇의 전인지 알 수 없어 읽지 않는다.
  if ((m = match(String.raw`${LENGTH}\s*전`))) return token(m, () => null)
  if ((m = match(String.raw`(?:앞으로|지금부터)\s*(${LENGTH})(?:\s*(?:동안|간|내내))?`))) { const l = lengthOf(m[1]!); return token(m, () => ({ from: today, to: addDays(plus(today, l), -1) })) }
  if ((m = match(String.raw`(${LENGTH})\s*(동안|간(?!격)|내내)`))) { const l = lengthOf(m[1]!); return token(m, () => (l.days === 1 ? null : { from: today, to: addDays(plus(today, l), -1) }), { length: l, marked: true }) }
  if ((m = match(String.raw`(\d{1,2})일(?=까지|부터|에(?!\s*(?:\d|한|두|세))|은|날|로|\s*[~,])`))) {
    const dd = Number(m[1])
    return token(m, (after = today) => { for (let n = 0; n < 3; n++) { const first = addMonths(`${after.slice(0, 7)}-01`, n); const day = makeDate(Number(first.slice(0, 4)), Number(first.slice(5, 7)), dd); if (day && day >= after) return one(day) } return null })
  }
  // "하루 1시간씩"의 하루는 기간이 아니다.
  if ((m = match(LENGTH)) && m[0] !== '하루') return token(m, () => null, { length: lengthOf(m[0]) })

  if ((m = match(String.raw`(이번|다음|다다음|담|지난)\s*달\s*(?:(\d{1,2})일|(초|중순|말))?`)) || (m = match(String.raw`(이달)\s*(?:(\d{1,2})일|(초|중순|말))?`))) {
    const first = addMonths(`${today.slice(0, 7)}-01`, ({ 다음: 1, 담: 1, 다다음: 2, 지난: -1 } as Record<string, number>)[m[1]!] ?? 0)
    const [y, mm, dd, part] = [Number(first.slice(0, 4)), Number(first.slice(5, 7)), m[2], m[3]]
    return token(m, () => (dd ? one(makeDate(y, mm, Number(dd))) : partOf(y, mm, part)))
  }
  if ((m = match('월말'))) return token(m, () => partOf(year, month, '말'))

  const monday = (word: string) => addDays(weekOf(today), ({ 지난: -7, 다음: 7, 담: 7, 차: 7, 다다음: 14 } as Record<string, number>)[word] ?? 0)
  if ((m = match(String.raw`(지난|이번|다음|다다음|담|금|차)\s*(?:주의?\s*)?주말`))) { const sat = addDays(monday(m[1]!), 5); return token(m, () => ({ from: sat, to: addDays(sat, 1) })) }
  if ((m = match(String.raw`(지난|이번|다음|다다음|담|금|차)\s*주(?!제)(?:\s*(평일)|\s*([월화수목금토일])요일|\s*(${LIST})(?:요일)?)?`))) {
    const [, word, plain, day, list] = m
    const first = monday(word!)
    return token(m, () => (day ? one(addDays(first, DAYS.indexOf(day))) : plain ? { from: first, to: addDays(first, 4) }
      : { from: first, to: addDays(first, 6), ...(list ? { weekdays: sorted([...list].filter((x) => DAYS.includes(x)).map(dayIndex)) } : {}) }), { week: true })
  }
  const repeat = (list: number[]): Token['at'] => (after = today) => ({ from: after, to: c.end, weekdays: sorted(list), repeats: true })
  if ((m = match(String.raw`매주\s*(?:([월화수목금토일])요일|(${LIST})(?:요일)?)(?:마다)?`))) return token(m, repeat([...(m[1] ?? m[2])!].filter((x) => DAYS.includes(x)).map(dayIndex)))
  if ((m = match(String.raw`([월화수목금토일])요일마다|(${LIST})(?:요일)?(?:마다)?`)) && !/^[금수]일$/.test(m[0])) return token(m, repeat([...(m[1] ?? m[2])!].filter((x) => DAYS.includes(x)).map(dayIndex)))
  if ((m = match(String.raw`(?:매주|매)\s*주말|주말마다`))) return token(m, repeat([6, 0]))
  if ((m = match(String.raw`(?:매주\s*)?평일(?:마다)?`))) return token(m, repeat([1, 2, 3, 4, 5]))
  if ((m = match(String.raw`(?:(?:돌아)?오는\s*)?([월화수목금토일])요일`))) { const want = dayIndex(m[1]!); return token(m, (after = today) => one(addDays(after, (want - weekday(after) + 7) % 7))) }
  if ((m = match(String.raw`(?:(?:돌아)?오는\s*)?주말`))) return token(m, (after = today) => { const sat = addDays(weekOf(after), 5); return { from: sat, to: addDays(sat, 1) } })

  const words: [string, number][] = [['내일\\s*모레', 2], ['모레', 2], ['글피', 3], ['내일', 1], ['명일', 1], ['오늘', 0], ['금일', 0], ['어제', -1], ['그저께', -2], ['그제', -2]]
  for (const [word, n] of words) if ((m = match(word))) return token(m, () => one(addDays(today, n)))
  if (c.last) {
    const { last } = c
    if ((m = match(String.raw`그\s*(?:다음\s*날|이튿날)`))) return token(m, () => one(addDays(last.to, 1)))
    if ((m = match(String.raw`그\s*(?:날|때|기간|주)(?![가-힣]*\s*그)`))) return token(m, () => ({ ...last }))
  }
  if ((m = match(String.raw`시험\s*(까지|(?:보기\s*)?전날까지|(?:보기\s*)?전까지|전날|직전|다음\s*날|끝나(?:고|면|는\s*대로)|이후|후|뒤)`))) {
    const exam = examFor(text, i, c)
    const word = m[1]!.replace(/\s/g, '')
    if (!exam) return token(m, () => null)
    if (word.endsWith('까지')) return token(m, () => ({ from: today, to: addDays(exam, -1) }), { until: true })
    if (word === '전날') return token(m, () => one(addDays(exam, -1)))
    if (word === '직전') return token(m, () => ({ from: addDays(exam, -10), to: addDays(exam, -1) }))
    if (word === '다음날') return token(m, () => one(addDays(exam, 1)))
    return token(m, () => one(addDays(exam, 1)), { open: true })
  }
  if ((m = match(String.raw`(?:프로젝트|계획|방학)[가이]?\s*(?:끝날?|종료일?|마지막\s*날)\s*(?:때\s*)?까지|끝까지`))) return token(m, () => ({ from: today, to: c.end }), { until: true })
  return null
}
function partOf(year: number, month: number, part?: string): Found {
  const last = lastOf(year, month)
  const [a, b] = part === '초' ? [1, 10] : part === '중순' ? [11, 20] : part === '말' ? [21, last] : [1, last]
  return { from: `${year}-${pad(month)}-${pad(a!)}`, to: `${year}-${pad(month)}-${pad(b!)}` }
}
/** 바로 앞에서 말한 과목의 시험. 과목을 말하지 않았으면 시험이 하나일 때만 */
function examFor(text: string, at: number, c: DateContext) {
  const named = c.exams.map((e) => ({ ...e, at: text.lastIndexOf(e.name, at) })).filter((e) => e.at >= 0).sort((a, b) => b.at - a.at)
  return named[0]?.date ?? (c.exams.length === 1 ? c.exams[0]!.date : null)
}

/** 말에 나온 기간을 차례로 돌려준다. 읽을 수 없는 표현은 추측하지 않고 뺀다. */
export function readDates(said: string, c: DateContext): Period[] {
  // "2주 뒤로 미뤄졌어"는 날짜가 아니라 미뤄진 길이다.
  const text = said.replace(SHIFT, (x) => ' '.repeat(x.length))
  const tokens: Token[] = []
  for (let i = 0; i < text.length; i++) { const t = text[i] !== ' ' ? tokenAt(text, i, c) : null; if (t) { tokens.push(t); i = t.end - 1 } }
  const found: Period[] = []
  for (let n = 0; n < tokens.length; n++) {
    const t = tokens[n]!
    const previous = tokens[n - 1]
    const joined = previous && /^\s*(?:이랑|랑|하고|와|과|이나|나|,|·|및)?\s*$/.test(text.slice(previous.end, t.start))
    if (t.length && (!t.marked || joined)) continue
    const base = joined && found.length ? found.at(-1)!.from : undefined
    const at = t.at(base && previous?.week ? base : undefined)
    if (!at) continue
    const tail = text.slice(t.end)
    const starts = t.open || /^\s*(?:부터|에서부터|[~∼～-])/.test(tail)
    const mark = /^\s*(?:에서부터|부터|[~∼～-])/.exec(tail)?.[0].length ?? 0
    let end = t.end + mark
    const next = tokens[n + 1]
    const gap = next ? text.slice(end, next.start) : ''
    let period: Omit<Period, 'words'> = { from: at.from, to: at.to, ...(at.weekdays ? { weekdays: at.weekdays } : {}) }
    const until = (x: Token) => x.until || /^\s*까지/.test(text.slice(x.end))
    if (starts) {
      const symbol = /[~∼～-]/.test(tail.slice(0, mark))
      let last: Found | null = null
      if (next && gap.length <= 20 && next.length && (next.marked || !gap.trim())) last = { from: at.from, to: addDays(plus(at.from, next.length), -1) }
      else if (next && (symbol ? !gap.trim() : gap.length <= 20 && until(next))) last = next.at(at.from)
      else if (next && gap.length <= 6) { const r = next.at(at.from); if (r?.repeats) last = r }
      if (last && last.to >= at.from) {
        period = { from: at.from, to: last.to, ...(last.weekdays ? { weekdays: last.weekdays } : {}) }
        end = next!.end
        n++
      } else period = { from: at.from, to: c.end < at.from ? at.from : c.end, open: true, ...(at.weekdays ? { weekdays: at.weekdays } : {}) }
    } else {
      if (until(t)) period = { ...period, from: [c.today, at.to].sort()[0]!, until: true }
      const r = next && gap.length <= 6 ? next.at(period.from) : null
      // "다음 달은 수요일마다", "2월 10일까지 매주 수요일"
      if (r?.repeats && !at.weekdays && at.from !== at.to || r?.repeats && period.until) { period = { from: period.from, to: period.to, weekdays: r!.weekdays! }; end = next!.end; n++ }
    }
    const after = /^\s*까지/.exec(text.slice(end))?.[0].length ?? 0
    end += after
    const not = /^\s*(?:은|는|이|가)?\s*(?:말고|아니라|아니고|대신)/.test(text.slice(end))
    found.push({ words: said.slice(t.start, end).trim(), ...period, ...(not ? { not: true as const } : {}) })
  }
  return found
}

export const daysOf = (p: { from: string; to: string; weekdays?: number[] }) => {
  const days: string[] = []
  for (let d = p.from; d <= p.to && days.length < 800; d = addDays(d, 1)) if (!p.weekdays || p.weekdays.includes(weekday(d))) days.push(d)
  return days
}

// ───────── 시간과 비율 ─────────

/** 말에 나온 공부 시간(분). "3시에"처럼 시각은 읽지 않는다. */
export const readMinutes = (text: string) => [...text.matchAll(new RegExp(String.raw`(?<![가-힣\d.])(\d+(?:\.\d+)?|${Object.keys(COUNT).join('|')})\s*시간(?:\s*(반)|\s*(\d{1,2})\s*분)?|(?<![\d.])(\d{1,3})\s*분(?![의기])`, 'g'))]
  .map((m) => (m[4] ? Number(m[4]) : Math.round((COUNT[m[1]!] ?? Number(m[1])) * 60) + (m[2] ? 30 : Number(m[3] ?? 0))))
/** "1시간 줄여 줘"처럼 지금과 견준 시간. 하루에 얼마인지는 알 수 없다. */
export const relativeTime = (text: string) => /(?:시간|분)\s*(?:정도|쯤|씩|만)?\s*(?:더|덜|줄|늘)/.test(text)

/** 말에 나온 비율(%). 두 배는 100, 절반은 50 */
export const readPercents = (text: string) => [
  ...[...text.matchAll(/(\d{1,3})\s*(?:%|퍼센트|프로(?!젝|그))/g)].map((m) => Number(m[1])),
  ...[...text.matchAll(/(\d(?:\.\d)?|두|세)\s*배(?![가-힣]*치)/g)].map((m) => Math.round(((COUNT[m[1]!] ?? Number(m[1])) - 1) * 100)).filter((n) => n > 0),
  ...(/절반|반으로/.test(text) ? [50] : []),
]
/** 비율을 말하지 않았을 때의 기본값. 화면에서 바꿀 수 있다. */
export const usualPercent = (text: string) => (/조금|살짝|약간/.test(text) ? 15 : /많이|확|대폭|훨씬|집중/.test(text) ? 50 : 30)

/** 앞 글자의 받침에 맞는 조사를 붙인다. 영문 약자는 글자 이름대로 읽는다. */
export const josa = (word: string, with_: '은' | '을' | '이에요') => {
  const last = word.trim().at(-1) ?? ''
  const closed = /[가-힣]/.test(last) ? (last.charCodeAt(0) - 0xac00) % 28 > 0 : /[lmnr013678]/i.test(last)
  return word + (closed ? with_ : { 은: '는', 을: '를', 이에요: '예요' }[with_])
}
