import type { NewTask } from '../../data/types'

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const date = /^\d{4}-\d{2}-\d{2}$/

export function readStudyPlan(text: string): NewTask[] {
  if (text.length > 1_000_000) throw new Error('JSON은 100만 자 이하여야 해요.')
  const input: unknown = JSON.parse(text)
  if (!Array.isArray(input) || input.length < 1 || input.length > 1000) throw new Error('일정 1~1,000개를 JSON 배열로 입력해 주세요.')
  return input.map((entry, index) => {
    const { subjectId, materialId, sectionId, date: day, startTime, title, scope, plannedMinutes } = entry ?? {}
    if (
      typeof subjectId !== 'string' || !uuid.test(subjectId) ||
      (materialId != null && (typeof materialId !== 'string' || !uuid.test(materialId))) ||
      (sectionId != null && (!materialId || typeof sectionId !== 'string' || !sectionId.trim() || sectionId.length > 100)) ||
      typeof day !== 'string' || !date.test(day) || !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day ||
      typeof startTime !== 'string' || !time.test(startTime) ||
      typeof title !== 'string' || !title.trim() || title.length > 300 ||
      typeof scope !== 'string' || scope.length > 2000 ||
      !Number.isInteger(plannedMinutes) || plannedMinutes < 1 || plannedMinutes > 1440
    ) throw new Error(`${index + 1}번째 일정의 필드를 확인해 주세요.`)
    return { subjectId, materialId: materialId ?? undefined, ...(sectionId != null ? { sectionId } : {}), date: day, startTime, title, scope, plannedMinutes }
  })
}
