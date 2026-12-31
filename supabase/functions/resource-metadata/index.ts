import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { fetchYoutubeTitle, youtubeVideo } from './youtube.ts'
import { bookCatalog, catalogTarget, playlistCatalog, videoCatalog } from './catalog.ts'

class ProviderError extends Error {
  constructor(readonly status: number) { super('Catalog provider rejected the request') }
}

async function readCatalog(url: URL): Promise<Record<string, unknown>> {
  const response = await fetch(url, { signal: AbortSignal.timeout(6000) })
  if (!response.ok) {
    let quota = false
    if (response.status === 403 && url.hostname === 'www.googleapis.com') {
      const body = await response.json().catch(() => null)
      quota = body?.error?.errors?.some(({ reason }: { reason?: string }) => reason === 'quotaExceeded' || reason === 'dailyLimitExceeded')
    }
    throw new ProviderError(quota ? 429 : response.status)
  }
  return response.json()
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
  try {
    if (Number(request.headers.get('content-length')) > 8192) return json({ code: 'invalid_url' }, 400)
    const body = await request.text()
    if (body.length > 8192) return json({ code: 'invalid_url' }, 400)
    const input = JSON.parse(body)
    video = youtubeVideo(input?.url)
    catalog = catalogTarget(input?.url)
  } catch {
    return json({ code: 'invalid_url' }, 400)
  }
  const apiKey = Deno.env.get('YOUTUBE_DATA_API_KEY')
  const target = catalog?.kind === 'playlist' && video && !apiKey
    ? null
    : catalog ?? (video && apiKey ? { kind: 'video' as const, id: video.id } : null)
  if (target) {
    if (target.kind !== 'book' && !apiKey) return json({ code: 'youtube_key_required' }, 501)
    const key = `${target.kind}:${target.id}`
    const cache = supabase.from('catalog_cache')
    const previous = await cache.select('value').eq('owner', user.id).eq('key', key)
      .gt('refreshed_at', new Date(Date.now() - 7 * 86_400_000).toISOString()).maybeSingle()
    if (previous.error) return json({ code: 'storage_unavailable' }, 503)
    if (previous.data) return json(previous.data.value)
    try {
      const entry = target.kind === 'book'
        ? await bookCatalog(target.id, readCatalog)
        : target.kind === 'playlist'
          ? await playlistCatalog(target.id, apiKey!, readCatalog)
          : await videoCatalog(target.id, apiKey!, readCatalog)
      if (!entry) return json({ code: 'no_public_data' }, 404)
      const saved = await cache.upsert({ owner: user.id, key, value: entry, refreshed_at: new Date().toISOString() })
      return saved.error ? json({ code: 'storage_unavailable' }, 503) : json(entry)
    } catch (error) {
      const status = error instanceof ProviderError ? error.status : 502
      if (status === 429 || status === 404) return json({ code: status === 429 ? 'quota' : 'no_public_data' }, status)
      return json({ code: 'provider_unavailable' }, 502)
    }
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
