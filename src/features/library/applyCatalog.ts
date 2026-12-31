import type { Catalog } from '@/data/catalog'
import type { MaterialSection } from '@/data/types'
import { youtubeVideoId } from '../../data/progress.ts'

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

export interface PlaylistMerge { draft: Draft; added: number; kept: number }

/**
 * 재생목록을 편집 내용에 합친다. 같은 강의는 ID, 완료 표시, 고친 제목을 그대로 두어 진도와 일정 연결을 지킨다.
 * 재생목록에 없는 기존 항목도 지우지 않고 뒤에 남긴다.
 */
export function applyPlaylist(draft: Draft, list: Catalog, completed: number, applied?: Draft): PlaylistMerge {
  const rest = filled(draft.rows)
  // 주소로 먼저 찾고, 주소를 저장하기 전에 만든 항목은 제목으로 찾는다.
  const take = (match: (row: MaterialSection) => boolean) => {
    const index = rest.findIndex(match)
    return index < 0 ? undefined : rest.splice(index, 1)[0]
  }
  const sections = list.sections ?? []
  const found = sections.map((item) => take((row) => Boolean(row.url) && row.url === item.url))
  let added = 0
  const rows = sections.map((item, i) => {
    const old = found[i] ?? take((row) => !row.url && row.title.trim() === item.title)
    if (old) return { ...old, url: item.url, videoId: youtubeVideoId(item.url), durationSeconds: item.durationSeconds ?? old.durationSeconds }
    added++
    return { ...item, videoId: youtubeVideoId(item.url), id: crypto.randomUUID(), done: false }
  })
  const next = [...rows, ...rest]
  return {
    added, kept: rows.length - added + rest.length,
    draft: {
      title: !draft.title.trim() || draft.title === applied?.title ? list.title : draft.title,
      source: draft.source.trim() && draft.source !== applied?.source ? draft.source : '유튜브',
      total: String(Math.max(next.length, completed)), rows: next,
    },
  }
}

export const totalSeconds = (rows: { durationSeconds?: number }[]) => rows.reduce((sum, row) => sum + (row.durationSeconds ?? 0), 0)
