import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { fetchYoutubeTitle, youtubeVideo } from './youtube.ts'
import { bookCatalog, searchBooks } from './books.ts'
import { catalogTarget, playlistCatalog, videoCatalog, type Progress } from './catalog.ts'

class ProviderError extends Error {
  constructor(readonly status: number, readonly code = 'provider_unavailable') { super('Catalog provider rejected the request') }
}

const reasons: Record<string, [number, string]> = {
  quotaExceeded: [429, 'quota'], dailyLimitExceeded: [429, 'quota'],
  rateLimitExceeded: [429, 'busy'], userRateLimitExceeded: [429, 'busy'],
  playlistItemsNotAccessible: [404, 'playlist_private'], playlistNotFound: [404, 'playlist_private'], playlistForbidden: [404, 'playlist_private'],
  keyInvalid: [501, 'youtube_key_invalid'], accessNotConfigured: [501, 'youtube_key_invalid'], ipRefererBlocked: [501, 'youtube_key_invalid'],
}
async function readCatalog(url: URL): Promise<Record<string, unknown>> {
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) })
  if (response.ok) return response.json()
  if (url.hostname === 'www.googleapis.com') {
    const { error } = await response.json().catch(() => ({})) as { error?: { errors?: { reason?: string }[]; details?: { reason?: string }[] } }
    for (const { reason } of error?.errors ?? []) if (reason && reasons[reason]) throw new ProviderError(...reasons[reason])
    if (error?.details?.some(({ reason }) => reason === 'API_KEY_INVALID')) throw new ProviderError(501, 'youtube_key_invalid')
  }
  throw new ProviderError(response.status)
}

/** 예전 목차 파일은 EUC-KR일 수 있다. */
async function readText(url: URL) {
  const response = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: 'error' })
  if (!response.ok || Number(response.headers.get('content-length')) > 1_000_000) throw new ProviderError(response.status)
  const bytes = await response.arrayBuffer()
  if (bytes.byteLength > 1_000_000) throw new ProviderError(502)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  catch { return new TextDecoder('euc-kr').decode(bytes) }
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const json = (data: object, status = 200) => Response.json(data, { status, headers: cors })

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (request.method !== 'POST') return json({ code: 'method' }, 405)
  const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!token) return json({ code: 'unauthenticated' }, 401)

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: { user } } = await supabase.auth.getUser(token)
  if (!user) return json({ code: 'unauthenticated' }, 401)

  let video: ReturnType<typeof youtubeVideo>
  let catalog: ReturnType<typeof catalogTarget>
  let title = ''
  let stream = false
  try {
    if (Number(request.headers.get('content-length')) > 8192) return json({ code: 'invalid_url' }, 400)
    const body = await request.text()
    if (body.length > 8192) return json({ code: 'invalid_url' }, 400)
    const input = JSON.parse(body)
    video = youtubeVideo(input?.url)
    catalog = catalogTarget(input?.url)
    stream = input?.stream === true
    if (typeof input?.title === 'string') title = input.title.replace(/\s+/g, ' ').trim()
    // ISBN처럼 생겼지만 검증 숫자가 틀린 입력
    if (!catalog && typeof input?.url === 'string' && /^(?:\d{9}[\dX]|\d{13})$/i.test(input.url.replace(/[-\s]/g, ''))) return json({ code: 'invalid_isbn' }, 400)
  } catch {
    return json({ code: 'invalid_url' }, 400)
  }
  const days = (count: number) => new Date(Date.now() - count * 86_400_000).toISOString()
  const bookSources = { nlkKey: Deno.env.get('NLK_API_KEY'), json: readCatalog, text: readText }
  if (title || catalog?.kind === 'book') {
    if (title && (title.length < 2 || title.length > 100)) return json({ code: 'invalid_title' }, 400)
    // 키를 등록하면 키 없이 저장한 결과는 쓰지 않는다.
    const key = `${bookSources.nlkKey ? 'book3' : 'book3-open'}:${title ? `title:${title.toLowerCase()}` : catalog!.id}`
    const cache = supabase.from('catalog_cache')
    const previous = await cache.select('value').eq('owner', user.id).eq('key', key).gt('refreshed_at', days(title ? 1 : 7)).maybeSingle()
    if (previous.data) return json(previous.data.value)
    try {
      const { korean, ...found } = title ? await searchBooks(title, bookSources) : await bookCatalog(catalog!.id, bookSources)
      const value = 'results' in found ? { ...found, korean } : found.entry
      if (!value || ('results' in value && !value.results.length)) return json({ code: 'no_public_data', korean }, 404)
      // 저장하지 못해도 조회 결과는 돌려준다. 제공자 하나가 실패한 결과는 남기지 않는다.
      if (korean !== 'unavailable') await cache.upsert({ owner: user.id, key, value, refreshed_at: new Date().toISOString() })
      return json(value)
    } catch {
      return json({ code: 'provider_unavailable' }, 502)
    }
  }
  const apiKey = Deno.env.get('YOUTUBE_DATA_API_KEY')
  const target = catalog?.kind === 'playlist' && video && !apiKey
    ? null
    : catalog ?? (video && apiKey ? { kind: 'video' as const, id: video.id } : null)
  if (target) {
    if (!apiKey) return json({ code: 'youtube_key_required' }, 501)
    // 앞의 50개만 저장한 예전 캐시와 섞이지 않게 이름을 바꿨다.
    const key = `${target.kind}2:${target.id}`
    const cache = supabase.from('catalog_cache')
    const previous = await cache.select('value').eq('owner', user.id).eq('key', key).gt('refreshed_at', days(target.kind === 'playlist' ? 1 : 7)).maybeSingle()
    if (previous.data) return json(previous.data.value)
    const load = async (progress?: Progress): Promise<{ data: object; status: number }> => {
      try {
        const entry = target.kind === 'playlist'
          ? await playlistCatalog(target.id, apiKey, readCatalog, progress)
          : await videoCatalog(target.id, apiKey, readCatalog)
        if (!entry) return { data: { code: target.kind === 'playlist' ? 'playlist_private' : 'no_public_data' }, status: 404 }
        // 저장하지 못해도 조회 결과는 돌려준다.
        await cache.upsert({ owner: user.id, key, value: entry, refreshed_at: new Date().toISOString() })
        return { data: entry, status: 200 }
      } catch (error) {
        return error instanceof ProviderError && error.code !== 'provider_unavailable'
          ? { data: { code: error.code }, status: error.status } : { data: { code: 'provider_unavailable' }, status: 502 }
      }
    }
    if (!stream) {
      const { data, status } = await load()
      return json(data, status)
    }
    const encoder = new TextEncoder()
    let open = true
    return new Response(new ReadableStream({
      async start(controller) {
        const send = (event: object) => {
          if (!open) return
          try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`)) } catch { open = false }
        }
        const { data, status } = await load((loaded, total) => send({ loaded, total }))
        send(status === 200 ? { entry: data } : data)
        if (open) controller.close()
      },
      cancel() { open = false },
    }), { headers: { ...cors, 'Content-Type': 'text/event-stream' } })
  }
  if (!video) return json({ code: 'unsupported_url' }, 400)

  const cache = supabase.from('resource_metadata')
  const previous = await cache.select('title').eq('owner', user.id).eq('video_id', video.id)
    .gt('refreshed_at', new Date(Date.now() - 7 * 86_400_000).toISOString()).maybeSingle()
  if (previous.error) return json({ code: 'storage_unavailable' }, 503)
  if (previous.data) return json({ title: previous.data.title, source: video.source })

  try {
    const found = await fetchYoutubeTitle(video.source)
    if (!found.title) return json({ code: found.status === 429 ? 'quota' : 'no_public_title' }, found.status)
    const saved = await cache.upsert({
      owner: user.id, video_id: video.id, title: found.title, refreshed_at: new Date().toISOString(),
    })
    if (saved.error) return json({ code: 'storage_unavailable' }, 503)
    return json({ title: found.title, source: video.source })
  } catch {
    return json({ code: 'provider_unavailable' }, 502)
  }
})
