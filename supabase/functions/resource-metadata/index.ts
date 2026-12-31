import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { fetchYoutubeTitle, youtubeVideo } from './youtube.ts'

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
  try {
    if (Number(request.headers.get('content-length')) > 8192) return json({ code: 'invalid_url' }, 400)
    const body = await request.text()
    if (body.length > 8192) return json({ code: 'invalid_url' }, 400)
    const input = JSON.parse(body)
    video = youtubeVideo(input?.url)
  } catch {
    return json({ code: 'invalid_url' }, 400)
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
