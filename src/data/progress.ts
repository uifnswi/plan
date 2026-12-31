/** 목차의 완료 상태와 진도 규칙. 화면과 저장소가 함께 쓴다. */
import type { Material, MaterialSection } from './types'

type Sections = Pick<Material, 'sections' | 'completedByTask'>

/** 직접 완료로 표시했거나, 연결된 일정을 끝낸 항목의 ID */
export const doneIds = (m: Sections) => new Set([...m.sections.filter((s) => s.done).map((s) => s.id), ...(m.completedByTask ?? [])])

/** 새 일정에 연결할 항목. 목차 순서 그대로 남은 것만 주고, keep에 있는 항목은 완료했어도 남긴다. */
export function sectionChoices(m: Sections, showDone: boolean, keep: (string | undefined)[] = []): (MaterialSection & { finished: boolean })[] {
  const finished = doneIds(m)
  return m.sections.map((s) => ({ ...s, finished: finished.has(s.id) })).filter((s) => showDone || !s.finished || keep.includes(s.id))
}
