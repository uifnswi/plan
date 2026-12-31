export interface CatalogUnit { title: string; range: string; durationSeconds?: number }
export interface CatalogEntry { title: string; source: string; sections: CatalogUnit[]; total?: number; partial?: boolean }

export function catalogTarget(input: unknown) {
  if (typeof input !== 'string' || input.length > 2048) return null
  const isbn = input.replace(/[-\s]/g, '').toUpperCase()
  if (/^(?:\d{9}[\dX]|\d{13})$/.test(isbn)) return { kind: 'book' as const, id: isbn }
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

export async function bookCatalog(isbn: string, read: Reader): Promise<CatalogEntry | null> {
  const source = `https://openlibrary.org/isbn/${isbn}`
  const book = await read(new URL(`${source}.json`))
  const title = text(book.title)
  if (!title) return null
  const sections = objects(book.table_of_contents).slice(0, 200).flatMap((item) => {
    const title = text(item.title)
    return title ? [{ title, range: text(item.pagenum, 60) }] : []
  })
  return {
    title, source, sections,
    total: typeof book.number_of_pages === 'number' && Number.isInteger(book.number_of_pages) && book.number_of_pages > 0
      ? book.number_of_pages : undefined,
  }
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
    sections: [{ title, range: '', durationSeconds }],
  } : null
}

export async function playlistCatalog(id: string, key: string, read: Reader): Promise<CatalogEntry | null> {
  const [list, payload] = await Promise.all([
    read(api('playlists', { part: 'snippet', id }, key)),
    read(api('playlistItems', { part: 'contentDetails', playlistId: id, maxResults: '50' }, key)),
  ])
  const title = text(object(objects(list.items)[0]?.snippet).title)
  const ids = objects(payload.items).map((item) => text(object(item.contentDetails).videoId)).filter((video) => /^[\w-]{11}$/.test(video))
  if (!title || !ids.length) return null
  const videos = await read(api('videos', { part: 'snippet,contentDetails', id: [...new Set(ids)].join(',') }, key))
  const byId = new Map(objects(videos.items).map((item) => [text(item.id), item]))
  const sections = ids.flatMap((video) => {
    const item = byId.get(video)
    const title = text(object(item?.snippet).title)
    const durationSeconds = playbackSeconds(object(item?.contentDetails).duration)
    return title ? [{ title, range: '', durationSeconds }] : []
  })
  const partial = Boolean(payload.nextPageToken) || sections.length !== ids.length
  return { title, source: `https://www.youtube.com/playlist?list=${id}`, sections,
    total: partial ? undefined : sections.length || undefined, partial }
}
