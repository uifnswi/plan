import type { Catalog } from '@/data/catalog'
import type { MaterialSection } from '@/data/types'

export interface Draft { title: string; total: string; source: string; rows: MaterialSection[] }

const filled = (rows: MaterialSection[]) => rows.filter((row) => row.title.trim())

/**
 * 교재 정보를 편집 내용에 넣는다. 사용자가 적은 이름, 분량, 목차는 바꾸지 않는다.
 * applied는 바로 전에 조회로 채운 내용이다. 그 뒤로 고치지 않은 값만 새 책의 값으로 바꾼다.
 */
export function applyBook(draft: Draft, book: Catalog, applied?: Draft): Draft {
  const rows = draft.rows === applied?.rows ? [] : filled(draft.rows)
  const total = draft.total === applied?.total ? '' : draft.total
  return {
    title: !draft.title.trim() || draft.title === applied?.title ? book.title : draft.title,
    source: [book.author, book.publisher].filter(Boolean).join(', ') || book.providers?.join(', ') || book.source,
    total: total || (book.total ? String(book.total) : ''),
    rows: rows.length ? draft.rows : (book.sections ?? []).map((row) => ({ ...row, id: crypto.randomUUID(), done: false })),
  }
}
