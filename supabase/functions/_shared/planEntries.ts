/** 계획 가져오기의 형식과 글 규칙. 화면의 JSON 가져오기와 AI 계획을 만드는 서버가 같은 코드를 쓴다. */

export interface PlanEntry {
  subjectId: string
  materialId?: string
  sectionId?: string
  date: string
  startTime: string
  title: string
  scope: string
  plannedMinutes: number
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const date = /^\d{4}-\d{2}-\d{2}$/

export const isUuid = (value: unknown): value is string => typeof value === 'string' && uuid.test(value)
export const isTime = (value: unknown): value is string => typeof value === 'string' && time.test(value)
export const isDate = (value: unknown): value is string =>
  typeof value === 'string' && date.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value

export function readEntries(input: unknown): PlanEntry[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > 1000) throw new Error('일정 1~1,000개를 JSON 배열로 입력해 주세요.')
  return input.map((entry, index) => {
    const { subjectId, materialId, sectionId, date: day, startTime, title, scope, plannedMinutes } = entry ?? {}
    if (
      !isUuid(subjectId) ||
      (materialId != null && !isUuid(materialId)) ||
      (sectionId != null && (!materialId || typeof sectionId !== 'string' || !sectionId.trim() || sectionId.length > 100)) ||
      !isDate(day) || !isTime(startTime) ||
      typeof title !== 'string' || !title.trim() || title.length > 300 ||
      typeof scope !== 'string' || scope.length > 2000 ||
      !Number.isInteger(plannedMinutes) || plannedMinutes < 1 || plannedMinutes > 1440
    ) throw new Error(`${index + 1}번째 일정의 필드를 확인해 주세요.`)
    return { subjectId, materialId: materialId ?? undefined, ...(sectionId != null ? { sectionId } : {}), date: day, startTime, title, scope, plannedMinutes }
  })
}

export function readStudyPlan(text: string): PlanEntry[] {
  if (text.length > 1_000_000) throw new Error('JSON은 100만 자 이하여야 해요.')
  return readEntries(JSON.parse(text))
}

const between = String.raw`(?:\s*[~\-–—∼～]\s*(\d+))?`
const pagePatterns = [
  new RegExp(String.raw`(\d+)${between}\s*(?:쪽|페이지|pages?\b|p\b)`, 'gi'),
  new RegExp(String.raw`\bp(?:p|ages?)?\.?\s*(\d+)${between}`, 'gi'),
  // 단위 없이 숫자만 적은 범위
  new RegExp(String.raw`^\s*(\d+)${between}\s*$`, 'g'),
]
/** 범위 글에서 가장 뒤쪽 번호. "3강", "1~40번"처럼 쪽이 아니면 0 */
export function lastPage(scope: string) {
  const found = pagePatterns.flatMap((pattern) => [...scope.matchAll(pattern)].flatMap((match) => [Number(match[1]), Number(match[2] ?? 0)]))
  return Math.max(0, ...found)
}

/** '매일'은 7, '주 3회'는 3. 정하지 않았거나 읽을 수 없으면 null */
export function weeklyGoal(text: string) {
  if (text.trim() === '매일') return 7
  const count = Number(/^주\s*([1-7])\s*회$/.exec(text.trim())?.[1])
  return count || null
}
