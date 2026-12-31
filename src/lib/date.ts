const DAY = 86_400_000
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)

/** to - from. 같은 날이면 0. */
export const daysBetween = (from: string, to: string) => Math.round((+utc(to) - +utc(from)) / DAY)

export function dateParts(iso: string) {
  const d = utc(iso)
  return { month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: `${WEEKDAYS[d.getUTCDay()]}요일` }
}

export const shortDate = (iso: string) => {
  const { month, day } = dateParts(iso)
  return `${month}월 ${day}일`
}

export const dDay = (today: string, target: string) => {
  const n = daysBetween(today, target)
  return n === 0 ? 'D-day' : n > 0 ? `D-${n}` : `D+${-n}`
}

export function duration(minutes: number) {
  const total = Math.floor(minutes)
  const h = Math.floor(total / 60)
  const m = total % 60
  return [h && `${h}시간`, (m || !h) && `${m}분`].filter(Boolean).join(' ')
}

export function clock(seconds: number) {
  const s = Math.floor(seconds)
  const pad = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(s / 3600)
  const rest = `${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
  return h ? `${h}:${rest}` : rest
}

export const addDays = (iso: string, n: number) => new Date(+utc(iso) + n * DAY).toISOString().slice(0, 10)
/** 일요일 0 ~ 토요일 6 */
export const weekdayOf = (iso: string) => utc(iso).getUTCDay()
export const weekdayName = (day: number) => WEEKDAYS[day]!
/** 월요일부터 시작하는 주의 첫날 */
export const weekStart = (iso: string) => addDays(iso, -((weekdayOf(iso) + 6) % 7))
export const dateRange = (from: string, to: string) =>
  Array.from({ length: Math.max(0, daysBetween(from, to) + 1) }, (_, i) => addDays(from, i))

export const toMinutes = (time: string) => {
  const [h = 0, m = 0] = time.split(':').map(Number)
  return h * 60 + m
}
/** 하루를 넘기면 23:59에서 멈춘다. */
export const addMinutes = (time: string, minutes: number) => {
  const total = Math.min(toMinutes(time) + minutes, 23 * 60 + 59)
  return toTime(total)
}
export const toTime = (total: number) => `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
/** 오후 7:00 */
export const clockTime = (time: string) => {
  const total = toMinutes(time)
  return `${total < 720 ? '오전' : '오후'} ${Math.floor(total / 60) % 12 || 12}:${String(total % 60).padStart(2, '0')}`
}

/** 2027년 1월 21일 목요일 */
export const fullDate = (iso: string) => `${iso.slice(0, 4)}년 ${shortDate(iso)} ${dateParts(iso).weekday}`
/** 옮긴 달에 같은 날이 없으면 그달의 마지막 날이 된다. */
export const addMonths = (iso: string, n: number) => {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number)
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10)
}
