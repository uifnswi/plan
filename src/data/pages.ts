/** PDF 쪽수와 학습 범위의 규칙. 화면과 저장소가 함께 쓴다. */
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
export const scopeProblem = (scope: string, pages: number | undefined) =>
  pages && lastPage(scope) > pages ? `이 PDF는 ${pages}쪽까지 있어요. 범위를 고쳐 주세요.` : undefined
