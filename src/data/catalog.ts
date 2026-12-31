import { db } from './supabaseClient'
import type { MaterialSection } from './types'

/** 공개 자료 조회 결과. 제공자가 주지 않은 값은 비어 있다. */
export interface Catalog {
  title: string
  source: string
  sections?: Omit<MaterialSection, 'id' | 'done'>[]
  total?: number
  partial?: boolean
  /** 비공개이거나 삭제돼 넣지 않은 영상 수 */
  unavailable?: number
  isbn?: string
  author?: string
  publisher?: string
  cover?: string
  providers?: string[]
  korean?: KoreanSource
}
/** 국내 교재 조회 상태. 키가 없거나 응답하지 않으면 해외 정보만 찾는다. */
export type KoreanSource = 'ready' | 'unconfigured' | 'unavailable'
export interface BookSearch {
  results: { isbn: string; title: string; author?: string; publisher?: string; total?: number; cover?: string; provider: string }[]
  korean: KoreanSource
}

export const koreanNotice: Partial<Record<KoreanSource, string>> = {
  unconfigured: '국내 교재 조회가 아직 설정되지 않아 해외 정보에서만 찾았어요.',
  unavailable: '국립중앙도서관이 응답하지 않아 해외 정보에서만 찾았어요.',
}
const messages: Record<string, string> = {
  quota: '오늘 쓸 수 있는 조회 횟수를 모두 썼어요. 내일 다시 시도하거나 직접 입력해 주세요.',
  busy: '유튜브에 조회가 몰렸어요. 1분쯤 뒤에 다시 시도해 주세요.',
  playlist_private: '비공개이거나 없는 재생목록이에요. 유튜브에서 공개나 일부 공개로 바꾼 뒤 다시 조회해 주세요.',
  youtube_key_invalid: '운영자의 YouTube Data API 키를 쓸 수 없어요. 키의 제한과 API 사용 설정을 확인해야 해요.',
  youtube_key_required: '재생목록 조회에는 운영자의 YouTube Data API 설정이 필요해요.',
  invalid_isbn: 'ISBN 숫자가 맞지 않아요. 책 뒤표지의 13자리나 10자리 숫자를 확인해 주세요.',
  invalid_title: '제목은 두 글자부터 100글자까지 넣어 주세요.',
  unsupported_url: '조회할 수 없는 주소나 검색어예요. ISBN이나 유튜브 주소를 확인해 주세요.',
  unauthenticated: '로그인이 끝났어요. 다시 로그인해 주세요.',
}

async function failure(error: unknown) {
  if (error && typeof error === 'object' && 'context' in error && error.context instanceof Response) {
    const body = await error.context.json().catch(() => null) as { code?: string; korean?: KoreanSource } | null
    if (body?.code === 'no_public_data' && body.korean) return new Error(`찾은 책이 없어요. ${koreanNotice[body.korean] ?? '제목이나 ISBN을 확인하거나 직접 입력해 주세요.'}`)
    if (body?.code && messages[body.code]) return new Error(messages[body.code])
    return new Error('공개 자료 정보를 확인하지 못했어요. 잠시 뒤 다시 시도하거나 직접 입력해 주세요.')
  }
  return new Error('자료를 조회하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.')
}
async function invoke<T>(body: object) {
  const { data, error } = await db().functions.invoke<T>('resource-metadata', { body })
  if (error || !data) throw await failure(error)
  return data
}

export const looksLikeIsbn = (input: string) => /^[\d-\s]{9,}[\dXx]$/.test(input.trim())
export const lookupCatalog = (url: string) => invoke<Catalog>({ url })

/** 재생목록을 조회하면서 읽은 강의 수를 알려 준다. */
export async function lookupPlaylist(url: string, onProgress: (loaded: number, total: number) => void, signal: AbortSignal): Promise<Catalog> {
  const { data, error } = await db().functions.invoke<Catalog | Response>('resource-metadata', { body: { url, stream: true }, signal })
  if (error || !data) throw await failure(error)
  // 저장된 결과는 한 번에 온다.
  if (!(data instanceof Response)) return data
  const reader = data.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read().catch(() => { throw new Error('조회하는 중에 연결이 끊겼어요. 다시 시도해 주세요.') })
    if (done) throw new Error('조회를 끝내지 못했어요. 다시 시도해 주세요.')
    buffer += value
    const events = buffer.split('\n\n')
    buffer = events.pop()!
    for (const event of events) {
      const message = JSON.parse(event.replace(/^data: /, '')) as { entry?: Catalog; code?: string; loaded?: number; total?: number }
      if (message.entry) return message.entry
      if (message.code) throw new Error(messages[message.code] ?? '재생목록을 조회하지 못했어요. 잠시 뒤 다시 시도해 주세요.')
      if (message.loaded !== undefined) onProgress(message.loaded, message.total ?? 0)
    }
  }
}
export const searchBooks = (title: string) => invoke<BookSearch>({ title })
