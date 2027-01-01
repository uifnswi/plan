import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { findPools, readQueries, SolvedError, type Saved } from './solved.ts'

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

  const body = await request.text()
  const queries = body.length > 8192 ? null : readQueries((() => { try { return JSON.parse(body) } catch { return null } })())
  if (!queries) return json({ code: 'invalid' }, 400)

  const id = Deno.env.get('SOLVED_AC_CLIENT_ID')
  const secret = Deno.env.get('SOLVED_AC_CLIENT_SECRET')
  const cache = () => supabase.from('catalog_cache').select('key,value,refreshed_at').eq('owner', user.id)
  try {
    return json(await findPools(queries, {
      configured: Boolean(id && secret),
      now: Date.now(),
      saved: async (keys) => (await cache().in('key', keys)).data as Saved[] | null ?? [],
      allSaved: async () => (await cache().like('key', 'solved4:%').order('refreshed_at', { ascending: false }).limit(200)).data as Saved[] | null ?? [],
      take: async (amount) => {
        const { data, error } = await supabase.rpc('take_solved_requests', { amount })
        if (error) throw error
        return data === true
      },
      async search(url) {
        const response = await fetch(url, {
          headers: { Accept: 'application/json', 'User-Agent': 'study-planner', 'x-client-id': id!, 'x-client-secret': secret! },
          signal: AbortSignal.timeout(12_000), redirect: 'error',
        })
        if (response.ok) return response.json()
        await response.body?.cancel()
        console.error('solved.ac', response.status)
        throw new SolvedError(response.status === 429 ? 'busy' : response.status === 401 || response.status === 403 ? 'key_invalid' : 'unavailable')
      },
      async save(key, value) {
        await supabase.from('catalog_cache').upsert({ owner: user.id, key, value, refreshed_at: new Date().toISOString() })
      },
    }))
  } catch {
    return json({ code: 'unavailable' }, 502)
  }
})
