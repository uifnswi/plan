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

// ───────── 과목 이름 ─────────

/** 같은 과목을 부르는 말 */
const ALIASES = [['컴활', '컴퓨터활용능력', '컴퓨터활용'], ['한능검', '한국사능력검정시험', '한국사능력검정', '한국사'], ['코테', '코딩테스트'], ['토익', 'toeic']]
/** 줄여 말할 때 빠지는 끝말. "컴활 1급 실기"를 "컴활"이나 "컴활 1급"으로 부른다. */
const SUFFIX = /(?:\d급|필기|실기|심화|기본|rc|lc|시험|준비|대비|공부)$/
/** 줄임말 바로 뒤에 붙을 수 있는 말. "한국사람"의 한국사는 과목이 아니다. */
const FOLLOWS = '은|는|이|가|을|를|의|도|만|과|와|랑|하고|에|로|으로|부터|까지|보다|처럼|말고|빼|대신|시험|공부|비중|과목|시간|복습|실기|필기|준비|일정|문제|강의|수업|진도|목표|집중|쪽|인데|예요'
const compact = (s: string) => s.replace(/\s/g, '').toLowerCase()

/** 과목을 부를 수 있는 말. 띄어쓰기를 뺀 소문자다. */
function formsOf(name: string): string[] {
  const stages = [compact(name)]
  for (let s = stages[0]!; SUFFIX.test(s);) { s = s.replace(SUFFIX, ''); if (s.length < 2) break; stages.push(s) }
  const anchor = stages.find((s) => ALIASES.some((group) => group.includes(s)))
  const others = anchor ? ALIASES.find((group) => group.includes(anchor))! : []
  return [...new Set([...stages, ...others.flatMap((o) => stages.filter((s) => s.length >= anchor!.length).map((s) => o + s.slice(anchor!.length)))])]
}

export interface Unclear { words: string; names: string[] }
/**
 * 줄임말, 별칭, 띄어쓰기가 다른 과목 이름을 등록된 이름으로 바꾼다. 등록된 과목에서만 찾는다.
 * 여러 과목에 맞는 말은 바꾸지 않고 unclear로 돌려준다. chosen은 사용자가 그 가운데 고른 과목이다.
 */
export function resolveNames(text: string, names: string[], titles: string[] = [], chosen?: string): { text: string; unclear: Unclear[] } {
  const owners = new Map<string, Set<string>>()
  for (const n of names) for (const f of formsOf(n)) owners.set(f, (owners.get(f) ?? new Set()).add(n))
  // 줄임말이 다른 과목의 이름 그대로면 그 과목이다.
  for (const n of names) owners.set(compact(n), new Set([n]))
  const word = (f: string) => [...f].map(plain).join(f.length >= 4 ? '\\s*' : '')
  const pattern = [
    ...names.map((n) => ({ size: compact(n).length, source: plain(n) })),
    ...[...owners.keys()].map((f) => ({ size: f.length, source: `(?<![가-힣A-Za-z\\d])${word(f)}${/급$/.test(f) ? '' : '(?!\\s*\\d급)'}(?=$|[^가-힣A-Za-z\\d]|${FOLLOWS})` })),
  ].sort((a, b) => b.size - a.size).map((x) => x.source).join('|')
  if (!pattern) return { text, unclear: [] }
  // 자료 제목 안의 말은 과목으로 바꾸지 않는다.
  const inside = titles.flatMap((t) => (t.trim() ? [...text.matchAll(new RegExp(plain(t.trim()), 'gi'))].map((m) => [m.index, m.index + m[0].length, compact(t).length] as const) : []))
  const unclear: Unclear[] = []
  const replaced = text.replace(new RegExp(pattern, 'gi'), (said: string, at: number) => {
    const found = [...owners.get(compact(said)) ?? []]
    if (!found.length || inside.some(([from, to, size]) => at >= from && at + said.length <= to && size > compact(said).length)) return said
    const name = found.length === 1 ? found[0]! : found.find((n) => n === chosen)
    if (name) return name
    if (!unclear.some((u) => compact(u.words) === compact(said))) unclear.push({ words: said, names: found })
    return said
  })
  return { text: replaced, unclear }
}
/** 여럿 가운데 하나를 고른 짧은 답인가. "1급이요", "컴활 1급" */
export function pickName(answer: string, names: string[]): string | null {
  const said = compact(answer).replace(/[.!~,]/g, '').replace(/(?:이에요|예요|이요|이야|입니다|으로|쪽|요|야|로|과목|시험)+$/, '')
  const exact = names.find((n) => compact(n) === said || formsOf(n).filter((f) => names.every((o) => o === n || !formsOf(o).includes(f))).includes(said))
  const found = exact ? [exact] : said.length >= 2 ? names.filter((n) => compact(n).includes(said)) : []
  return found.length === 1 ? found[0]! : null
}

// ───────── 목표까지 갈 수 있는지 묻는 말 ─────────

const PROGRESS = [
  /(?:목표|점수|합격|\d\s*점|\d\s*급).{0,15}(?:달성|이룰|이루|도달|맞출|맞추|채울|가능|될|할\s*수|붙|딸\s*수|나올|넘)/,
  /(?:(?:지금|현재|요즘|이)\s*(?:공부\s*|학습\s*)?(?:속도|페이스|추세)|(?:지금|이)(?:처럼|대로)).{0,25}(?:달성|될|되|끝|마치|마칠|가능|충분|괜찮|합격)/,
  /(?:까지|전에|안에|제때|다|모두|전부)\s.{0,15}(?:끝낼|끝내|마칠|마치)/,
]
/** 지금 속도로 목표나 남은 분량을 마칠 수 있는지 묻는가. 방법을 묻는 말은 아니다. */
export const asksProgress = (text: string) => /\?|까요?[\s.!~]*$|는지|가능(?:해|할|한)|수\s*있(?:어|나|니|을|는)/.test(text)
  && !/어떻게|어떡|방법|뭐|무엇|뭘|언제|왜|몇/.test(text) && PROGRESS.some((p) => p.test(text))

// ───────── 비중의 대상과 방향, 시험일 ─────────

/** 비중을 바꿔 달라는 말 하나. 늘릴지 줄일지와 누구의 시간인지는 AI의 답이 아니라 이것을 따른다. */
export interface Wish {
  less: boolean
  /** 시간을 바꿀 과목. 이름을 말하지 않았으면 비어 있다. */
  names: string[]
  /** "다른 과목"처럼 except와 names를 뺀 나머지 */
  others: boolean
  except: string[]
  /** 까닭이나 견줄 것으로만 말한 과목 */
  aside: string[]
  /** 모든 과목 */
  all: boolean
  /** "줄이지 마"처럼 하지 말라고 한 것 */
  not: boolean
  /** 이 말이 나온 부분 */
  words: string
}
const DO = String.raw`(?:하(?!니|느|는데|는\s*바람)|할|해(?!서|도|봤|왔)|했으면|공부(?!했|해서|하니|하느|하는데)|넣)`
const CHANGE = new RegExp([
  String.raw`(?<more>늘(?:려|리|릴|립|렸으면|었으면|어나게)|확대|보강|더\s*(?:많이\s*|자주\s*)?${DO}|(?<!너무\s*)많이\s*${DO})`,
  String.raw`(?<less>줄(?:여|이|일|입|였으면|었으면)|축소|감축|덜\s*${DO}|적게\s*${DO})`,
  String.raw`(?<up>높(?:여|이|일)|올(?:려|리|릴)|키(?:워|우|울))`, String.raw`(?<down>낮(?:춰|추|출)|내(?:려|리|릴))`,
].join('|'), 'g')
export const plain = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** 까닭을 말하는 부분의 끝. "미뤄졌으니", "바빠서", "부족한데" */
const REASON = /(?:으니까?|니까|지만|때문에|[가-힣]데|[가-힣](?<![에께과험고론본순문제독])서)(?=[\s,.!]|$)/g
const OTHERS = String.raw`다른\s*(?:과목|공부|것|거|건|걸|게|데)|나머지(?!\s*(?:분량|단원|강의|일정|시간|쪽|범위))|(?:그\s*)?(?:외|밖)의?\s*(?:과목|공부)`
const ALL = String.raw`모든\s*과목|전\s*과목|전체\s*과목|과목\s*(?:전부|모두|전체)`
const PARTICLE = String.raw`\s*(?:과목|공부|비중|시간|시험)?\s*만?(?:은|는|을|를|이|가)?\s*`
const JOINED = /^\s*(?:이랑|랑|하고|와|과|,|·|및|도|이나|나)?\s*(?:,\s*)?$/
interface Mention { name: string | null; all: boolean; from: number; to: number; role: 'target' | 'except' | 'keep' | 'compare' | 'reason' }

/** 글의 한 부분에 나온 과목과 그 구실 */
function mentionsIn(text: string, names: string[]): Mention[] {
  const pattern = new RegExp([`(?<others>${OTHERS})`, `(?<all>${ALL})`, ...(names.length ? [`(?<name>${[...names].sort((a, b) => b.length - a.length).map(plain).join('|')})`] : [])].join('|'), 'gi')
  const found = [...text.matchAll(pattern)]
  const list = found.map((m, i): Mention => {
    const tail = text.slice(m.index + m[0].length, found[i + 1]?.index)
    const starts = (words: string) => new RegExp(`^${PARTICLE}(?:${words})`).test(tail)
    const role = starts('말고|빼고|빼놓고|제외|외에|외의|이외|아니라|아닌|뺀|제쳐') ? 'except'
      : starts('그대로|유지|놔|건드리지|손대지') ? 'keep'
        : /^\s*(?:과목|공부|비중|시간)?\s*(?:보다|만큼|처럼|대신)/.test(tail) ? 'compare'
          : /미뤄|미루|밀렸|밀려|연기|늦춰|늦어|당겨|앞당|끝나|끝난|끝났|취소|바뀌|바뀐|여유|충분/.test(tail) ? 'reason' : 'target'
    return { name: m.groups!.name ? names.find((n) => n.toLowerCase() === m[0].toLowerCase())! : null, all: Boolean(m.groups!.all), from: m.index, to: m.index + m[0].length, role }
  })
  // "토익이랑 한능검 빼고"는 둘 다 뺀다.
  for (let i = list.length - 2; i >= 0; i--) if (list[i]!.role === 'target' && ['except', 'keep', 'compare'].includes(list[i + 1]!.role) && JOINED.test(text.slice(list[i]!.to, list[i + 1]!.from))) list[i]!.role = list[i + 1]!.role
  return list
}

/** 비중을 늘리거나 줄여 달라는 말을 차례로 읽는다. 대상, 빼는 과목, 까닭으로만 말한 과목을 나눈다. */
export function readWishes(said: string, names: string[]): Wish[] {
  const wishes: (Wish & { near: string[] })[] = []
  let start = 0
  for (const m of said.matchAll(CHANGE)) {
    const scope = said.slice(start, m.index)
    const tail = said.slice(m.index + m[0].length)
    const { more, up, down } = m.groups!
    // 빈도, 목표, 한도를 바꾸는 말은 비중이 아니다.
    if (/(?:빈도|횟수|우선\s*순위|목표|점수|한도|실력|수준|속도|휴식(?:\s*시간)?|쉬는\s*(?:날|시간))\S{0,2}\s*(?:(?:조금|더|좀|많이|주?\s*\d\S*|매일로?)\s*)*$/.test(scope)) { start = m.index + m[0].length; continue }
    if ((up || down) && !/비중|시간|공부량|분량/.test(scope)) continue
    // 이미 한 일을 말하는 것이다. "늘려 줬는데"
    if (/^\s*(?:줬|놨|놓은|놓았|뒀|둔|준)/.test(tail)) { start = m.index + m[0].length; continue }
    start = m.index + m[0].length
    const not = /^[가-힣]{0,2}\s*(?:주|싶)?지(?:는|도|를)?\s*(?:말|마|않|못)/.test(tail) || /^[가-힣]*\s*필요(?:는|가|도)?\s*없/.test(tail) || /^면\s*안/.test(tail) || /(?:^|\s)(?:안|못)\s*$/.test(scope)
    // 까닭이 아닌 마지막 부분에서 대상을 찾고, 거기에 없으면 앞부분에서 찾는다.
    const cuts = [0, ...[...scope.matchAll(REASON)].map((r) => r.index + r[0].length)]
    const parts = cuts.map((from, i) => mentionsIn(scope.slice(from, cuts[i + 1]), names).map((x) => ({ ...x, from: x.from + from, to: x.to + from })))
    const every = parts.flat()
    const part = parts.filter((p) => p.some((x) => x.role === 'target')).at(-1) ?? []
    const wish = { less: !(more || up), names: [] as string[], others: false, except: every.filter((x) => x.name && x.role === 'except').map((x) => x.name!), aside: [] as string[], all: false, not, words: scope + m[0], near: [] as string[] }
    const last = part.filter((x) => x.role === 'target').at(-1)
    if (last) {
      // "토익이랑 NCS를"처럼 이어서 말한 과목만 함께 본다.
      const joined = [last]
      for (const x of part.slice(0, part.indexOf(last)).reverse()) {
        if (x.role !== 'target' || !JOINED.test(scope.slice(x.to, joined.at(-1)!.from))) break
        joined.push(x)
      }
      wish.all = joined.some((x) => x.all)
      wish.others = !wish.all && joined.some((x) => !x.name)
      wish.names = joined.flatMap((x) => x.name ?? []).reverse()
    } else if (wish.except.length) wish.others = true // "한능검 빼고 늘려 줘"
    else wish.names = every.filter((x) => x.role === 'reason' && x.name).slice(-1).map((x) => x.name!)
    wish.near = every.flatMap((x) => (x.name && !wish.names.includes(x.name) ? [x.name] : []))
    wish.aside = every.flatMap((x) => (x.name && x.role !== 'target' && !wish.names.includes(x.name) ? [x.name] : []))
    wishes.push(wish)
  }
  // "다른 과목"에서 빠지는 것은 곁에서 말했거나 따로 부탁한 과목이다.
  return wishes.map(({ near, ...w }) => {
    if (!w.others) return { ...w, except: w.all ? w.except : [] }
    const except = [...(w.except.length ? w.except : near), ...wishes.flatMap((o) => (o.words === w.words ? [] : o.names))].filter((n) => !w.names.includes(n))
    return { ...w, except: [...new Set(except.length || w.names.length ? except : mentionsIn(said, names).flatMap((x) => x.name ?? []))] }
  })
}

/** 시험일이 바뀌었다는 말. 과목을 말하지 않았으면 name이 null이다. */
export function readExamMove(words: string, names: string[]): { name: string | null } | null {
  // "한국사능력검정시험 강의가 밀렸어"의 시험은 과목 이름이라 시험일 이야기가 아니다.
  const exams = names.filter((n) => n.includes('시험'))
  const named = exams.length ? new RegExp(String.raw`(?:${exams.map(plain).join('|')})(?=\s*(?:공부|강의|일정|문제|복습|계획|비중|시간|진도|과목|교재|책|시험))`, 'g') : null
  const masked = named ? words.replace(named, (n) => n.replaceAll('시험', '＊＊')) : words
  const said = words
  const moved = String.raw`(?:미뤄(?!지면)|미뤘|미루|밀렸|밀려|연기|늦춰|늦어|당겨(?!지면)|앞당|빨라(?!지면)|바뀌(?!면)|바뀐|변경|옮겨)`
  const m = new RegExp(String.raw`시험(?!\s*(?:공부|준비|대비|직전|복습))[^.!?\n]{0,25}?${moved}`).exec(masked)
  const list = mentionsIn(said, names).filter((x) => x.name)
  if (m) return { name: list.filter((x) => x.from <= m.index).at(-1)?.name ?? (list.length === 1 ? list[0]!.name : null) }
  // "컴활이 2주 미뤄졌어"
  const subject = readShifts(said).length && !/공부|일정|계획|강의/.test(said) ? list.find((x) => new RegExp(String.raw`^\s*(?:이|가|은|는)?\s[^.!?\n]{0,15}?${moved}`).test(said.slice(x.to))) : undefined
  return subject ? { name: subject.name } : null
}

/** 앞 글자의 받침에 맞는 조사를 붙인다. 영문 약자는 글자 이름대로 읽는다. */
export const josa = (word: string, with_: '은' | '을' | '이에요') => {
  const last = word.trim().at(-1) ?? ''
  const closed = /[가-힣]/.test(last) ? (last.charCodeAt(0) - 0xac00) % 28 > 0 : /[lmnr013678]/i.test(last)
  return word + (closed ? with_ : { 은: '는', 을: '를', 이에요: '예요' }[with_])
}
