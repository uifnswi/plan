/** PDF 쪽수와 학습 범위의 규칙. 화면과 저장소가 함께 쓴다. */
import { lastPage } from '../../supabase/functions/_shared/planEntries.ts'
import type { Material, MaterialContent } from './types'

export const PAGE_UNIT = '쪽'
export const isPdf = (content: MaterialContent | null | undefined) => content?.type === 'file' && content.mimeType === 'application/pdf'
/** 파일에서 읽어 저장한 실제 쪽수. PDF가 아니거나 아직 읽지 않았으면 undefined */
export const savedPages = (content: MaterialContent | null | undefined) => (content?.type === 'file' && isPdf(content) ? content.pages : undefined)

type Amount = Pick<Material, 'total' | 'unit' | 'completed'>
/** 적어 둔 전체 분량이 PDF의 실제 쪽수와 다른가 */
export const pagesDiffer = (m: Amount, pages: number) => m.total !== pages || m.unit !== PAGE_UNIT
/** 적어 둔 완료 분량을 그대로 쓸 수 없어 사용자가 다시 정해야 하는가 */
export const mustReenter = (m: Amount, pages: number) => m.completed > 0 && (m.completed > pages || m.unit !== PAGE_UNIT)

export { lastPage }
export const scopeProblem = (scope: string, pages: number | undefined) =>
  pages && lastPage(scope) > pages ? `이 PDF는 ${pages}쪽까지 있어요. 범위를 고쳐 주세요.` : undefined
