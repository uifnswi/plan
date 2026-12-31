import { isbn13 } from './books.ts'

export interface CatalogUnit { title: string; range: string; durationSeconds?: number; url?: string }
export interface CatalogEntry {
  title: string; source: string; sections: CatalogUnit[]; total?: number; partial?: boolean
  /** 비공개이거나 삭제돼 넣지 않은 영상 수 */
  unavailable?: number
  isbn?: string; author?: string; publisher?: string; cover?: string; providers?: string[]; korean?: 'ready' | 'unconfigured' | 'unavailable'
}

export function catalogTarget(input: unknown) {
  if (typeof input !== 'string' || input.length > 2048) return null
  const isbn = isbn13(input)
  if (isbn) return { kind: 'book' as const, id: isbn }
  if (!URL.canParse(input)) return null
  const url = new URL(input)
  const host = url.hostname.replace(/^(www|m)\./, '')
  const playlist = url.searchParams.get('list')
  if (['https:', 'http:'].includes(url.protocol) && ['youtube.com','youtu.be'].includes(host)
    && playlist && /^[\w-]{10,100}$/.test(playlist)) return { kind: 'playlist' as const, id: playlist }
  return null
}

type Reader = (url: URL) => Promise<Record<string, unknown>>
const text = (value: unknown, limit = 300) => typeof value === 'string' ? value.trim().slice(0, limit) : ''
const object = (input: unknown): Record<string, unknown> => input && typeof input === 'object' ? input as Record<string, unknown> : {}
const objects = (input: unknown) => Array.isArray(input) ? input.map(object) : []

export function playbackSeconds(value: unknown) {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(text(value))
  if (!match || !match.slice(1).some(Boolean)) return undefined
  const seconds = Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0)
  return Number.isSafeInteger(seconds) ? seconds : undefined
}

const api = (method: string, query: Record<string,string>, key: string) => {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${method}`)
  url.search = new URLSearchParams({ ...query, key }).toString()
  return url
}

export async function videoCatalog(id: string, key: string, read: Reader): Promise<CatalogEntry | null> {
  const payload = await read(api('videos', { part: 'snippet,contentDetails', id }, key))
  const item = objects(payload.items)[0]
  const title = text(object(item?.snippet).title)
  const durationSeconds = playbackSeconds(object(item?.contentDetails).duration)
  return title ? {
    title, source: `https://www.youtube.com/watch?v=${id}`, total: 1,
    sections: [{ title, range: '', durationSeconds, url: `https://www.youtube.com/watch?v=${id}` }],
  } : null
}

/** 유튜브 재생목록의 최대 영상 수인 5,000개까지 읽는다. */
const MAX_PAGES = 100
export type Progress = (loaded: number, total: number) => void

/**
 * 재생목록 전체를 순서대로 읽는다. 비공개이거나 삭제된 영상은 목차에 넣지 않고 개수만 센다.
 * 영상 정보는 페이지마다 이어서 조회해 전체 시간을 줄인다.
 */
export async function playlistCatalog(id: string, key: string, read: Reader, progress: Progress = () => {}): Promise<CatalogEntry | null> {
  const details = new Map<string, CatalogUnit>()
  const asked = new Set<string>()
  const order: string[] = []
  const lookups: Promise<void>[] = []
  let entries = 0
  let done = 0
  let total = 0
  let partial = false
  const describe = async (ids: string[], size: number) => {
    if (ids.length) {
      const videos = await read(api('videos', { part: 'snippet,contentDetails', id: ids.join(',') }, key))
      for (const item of objects(videos.items)) {
        const video = text(item.id)
        const title = text(object(item.snippet).title)
        if (title) details.set(video, { title, range: '', url: `https://www.youtube.com/watch?v=${video}`, durationSeconds: playbackSeconds(object(item.contentDetails).duration) })
      }
    }
    done += size
    progress(done, Math.max(total, done))
  }

  const list = read(api('playlists', { part: 'snippet', id }, key))
  // 앞에서 먼저 실패해도 처리되지 않은 오류로 남지 않게 한다.
  list.catch(() => {})
  const tokens = new Set<string>()
  let pageToken = ''
  for (let page = 0; ; page++) {
    if (page === MAX_PAGES) { partial = true; break }
    const payload = await read(api('playlistItems', { part: 'contentDetails', playlistId: id, maxResults: '50', ...(pageToken && { pageToken }) }, key))
    const items = objects(payload.items)
    entries += items.length
    total = Math.max(Number(object(payload.pageInfo).totalResults) || 0, entries)
    const ids = items.map((item) => text(object(item.contentDetails).videoId)).filter((video) => /^[\w-]{11}$/.test(video))
    order.push(...ids)
    const fresh = [...new Set(ids)].filter((video) => !asked.has(video))
    for (const video of fresh) asked.add(video)
    const lookup = describe(fresh, items.length)
    lookup.catch(() => {})
    lookups.push(lookup)
    pageToken = text(payload.nextPageToken, 500)
    if (!pageToken || tokens.has(pageToken)) break
    tokens.add(pageToken)
  }
  await Promise.all(lookups)
  const title = text(object(objects((await list).items)[0]?.snippet).title)
  const sections = order.flatMap((video) => details.get(video) ?? [])
  if (!title || !sections.length) return null
  return {
    title, source: `https://www.youtube.com/playlist?list=${id}`, sections, total: partial ? undefined : sections.length,
    partial, unavailable: entries - sections.length,
  }
}
