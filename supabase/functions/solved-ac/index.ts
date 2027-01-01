import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { AccountError, accessToken, authorizeUrl, randomText, readIdentity, readRedirect, readTokens, reasonOf, seal, sha256, STATE_MS, syncAccount, unseal, type Account, type Answer, type Api, type TokenStore } from './account.ts'
import { findPools, readLink, readQueries, readTags, SolvedError, tagBook, type ProblemLink, type Saved, type Tag } from './solved.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const json = (data: object, status = 200) => Response.json(data, { status, headers: cors })
const ORIGIN = 'https://solved.ac'
/** 유형 목록은 드물게 바뀌므로 하루 동안 다시 묻지 않는다. */
const TAGS = 'solved4:tags'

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

  const text = await request.text()
  const body = text.length > 8192 ? null : (() => { try { return JSON.parse(text) } catch { return null } })()
  const clientId = Deno.env.get('SOLVED_AC_CLIENT_ID')
  const secret = Deno.env.get('SOLVED_AC_CLIENT_SECRET')
  const configured = Boolean(clientId && secret)
  // 토큰 표는 서비스 역할만 읽는다. 아래의 모든 조회는 확인한 사용자 ID로 좁힌다.
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
  const mine = (table: string, columns: string) => admin.from(table).select(columns).eq('owner', user.id)
  const ok = <T>({ data, error }: { data: T; error: unknown }) => { if (error) throw error; return data }

  const send = async (path: string, init: RequestInit = {}): Promise<Answer> => {
    const response = await fetch(new URL(path, ORIGIN), {
      ...init, signal: AbortSignal.timeout(12_000), redirect: 'error',
      headers: { Accept: 'application/json', 'User-Agent': 'study-planner', 'x-client-id': clientId!, 'x-client-secret': secret!, ...init.headers },
    })
    // 오류에는 상태만 남긴다. 토큰과 응답 내용은 기록하지 않는다.
    if (!response.ok) console.error('solved.ac', response.status)
    return { status: response.status, body: await response.json().catch(() => null) }
  }
  const api: Api = {
    now: Date.now,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    token: (form) => send('/api/v4/oauth/token', { method: 'POST', body: new URLSearchParams(form) }),
    get: (path, access) => send(path, { headers: { Authorization: `Bearer ${access}` } }),
    take: async (amount) => ok(await supabase.rpc('take_solved_requests', { amount })) === true,
  }
  const tokens: TokenStore = {
    async read() {
      const row = ok(await mine('solved_tokens', 'access,accessExpiresAt,refresh').maybeSingle()) as { access: string; accessExpiresAt: string; refresh: string } | null
      if (!row) return null
      try { return { access: await unseal(row.access, secret!), refresh: await unseal(row.refresh, secret!), accessExpiresAt: row.accessExpiresAt } }
      // 앱 시크릿이 바뀌어 읽을 수 없으면 다시 연결해야 한다.
      catch { throw new AccountError('ended') }
    },
    async claim() {
      const now = new Date()
      const rows = ok(await admin.from('solved_tokens').update({ refreshingUntil: new Date(+now + 30_000).toISOString() }).eq('owner', user.id)
        .or(`refreshingUntil.is.null,refreshingUntil.lt.${now.toISOString()}`).select('owner'))
      return rows?.length === 1
    },
    async save(next) {
      ok(await admin.from('solved_tokens').update({ access: await seal(next.access, secret!), refresh: await seal(next.refresh, secret!), accessExpiresAt: next.accessExpiresAt, refreshingUntil: null }).eq('owner', user.id))
    },
    async release() { await admin.from('solved_tokens').update({ refreshingUntil: null }).eq('owner', user.id) },
  }
  const revoke = async (value: string) => (await send('/api/v4/oauth/revoke', { method: 'POST', body: new URLSearchParams({ token: value }) })).status === 200
  const forget = async () => { ok(await admin.rpc('forget_solved_account', { account: user.id })) }
  // catalog_cache는 서비스 역할에 권한이 없다. 로그인한 사용자의 권한으로 읽고 쓴다.
  const book = async () => {
    const saved = ok(await supabase.from('catalog_cache').select('value,refreshed_at').eq('owner', user.id).eq('key', TAGS).maybeSingle()) as { value: { tags: Tag[] }; refreshed_at: string } | null
    if (saved && Date.now() - Date.parse(saved.refreshed_at) < 86_400_000) return tagBook(saved.value.tags)
    const answer = configured ? await send('/api/v4/tags').catch(() => null) : null
    const tags = answer?.status === 200 ? readTags(answer.body) : []
    if (!tags.length) return tagBook(saved?.value.tags ?? null)
    const { error } = await supabase.from('catalog_cache').upsert({ owner: user.id, key: TAGS, value: { tags }, refreshed_at: new Date().toISOString() })
    if (error) console.error('catalog_cache', error.code)
    return tagBook(tags)
  }
  const account = async () => ok(await mine('solved_accounts', 'solvedId,syncedAt,cursor,tier,tierAt').maybeSingle()) as Account | null

  try {
    if (body?.action === 'search') {
      const queries = readQueries(body)
      if (!queries) return json({ code: 'invalid' }, 400)
      const cache = () => supabase.from('catalog_cache').select('key,value,refreshed_at').eq('owner', user.id)
      // 연결했으면 이미 푼 문제를 solved.ac가 알려 준다. 토큰을 쓸 수 없어도 추천은 계속한다.
      let access: string | undefined
      if (configured && await account()) access = await accessToken(api, tokens).catch(() => undefined)
      return json(await findPools(queries, {
        configured, now: Date.now(), take: api.take,
        saved: async (keys) => (await cache().in('key', keys)).data as Saved[] | null ?? [],
        allSaved: async () => (await cache().like('key', 'solved4:%').neq('key', TAGS).order('refreshed_at', { ascending: false }).limit(200)).data as Saved[] | null ?? [],
        book: () => book().catch(() => tagBook(null)),
        async search(url) {
          const { status, body: found } = await send(url.href, access ? { headers: { Authorization: `Bearer ${access}` } } : {})
          if (status === 200) return found
          throw new SolvedError(status === 429 ? 'busy' : status === 401 || status === 403 ? 'key_invalid' : 'unavailable')
        },
        async save(key, value) {
          await supabase.from('catalog_cache').upsert({ owner: user.id, key, value, refreshed_at: new Date().toISOString() })
        },
      }))
    }
    if (body?.action === 'disconnect') {
      // solved.ac가 응답하지 않아도 여기 있는 것은 지운다.
      const saved = configured ? await tokens.read().catch(() => null) : null
      const revoked = saved ? await revoke(saved.refresh).catch(() => false) : false
      await forget()
      return json({ reason: null, revoked })
    }
    if (!configured) return json({ reason: 'key_required' })

    if (body?.action === 'links') {
      const ids = Array.isArray(body.ids) ? [...new Set(body.ids as unknown[])] : []
      if (!ids.length || ids.length > 20 || !ids.every((id) => Number.isInteger(id) && Number(id) > 0)) return json({ code: 'invalid' }, 400)
      if (!await api.take(Math.ceil(ids.length / 3))) return json({ reason: 'busy', links: [] })
      const links = await Promise.all((ids as number[]).map(async (id) => {
        const { status, body: found } = await send(`/api/v4/problems/${id}`)
        return status === 200 ? readLink(found, id) : null
      }).map((found) => found.catch(() => null)))
      return json({ reason: null, links: links.filter((link): link is ProblemLink => link !== null) })
    }
    if (body?.action === 'start') {
      const redirectUri = readRedirect(body.redirectUri)
      if (!redirectUri || typeof body.autoSync !== 'boolean') return json({ code: 'invalid' }, 400)
      const [state, verifier] = [randomText(), randomText()]
      ok(await admin.from('solved_states').upsert({ owner: user.id, state: await sha256(state), verifier, redirectUri, autoSync: body.autoSync, createdAt: new Date().toISOString() }))
      return json({ reason: null, url: await authorizeUrl({ clientId: clientId!, redirectUri, state, verifier }) })
    }
    if (body?.action === 'finish') {
      if (typeof body.code !== 'string' || typeof body.state !== 'string' || !body.code) return json({ code: 'invalid' }, 400)
      // 이 계정이 시작한 연결만 받고, 한 번 읽으면 지운다.
      const [pending] = ok(await admin.from('solved_states').delete().eq('owner', user.id).eq('state', await sha256(body.state))
        .select('verifier,redirectUri,autoSync,createdAt')) as { verifier: string; redirectUri: string; autoSync: boolean; createdAt: string }[]
      if (!pending || Date.now() - Date.parse(pending.createdAt) > STATE_MS) throw new AccountError('invalid_state')
      if (!await api.take(1)) throw new AccountError('busy')
      const answer = await api.token({ grant_type: 'authorization_code', code: body.code, redirect_uri: pending.redirectUri, code_verifier: pending.verifier })
      let granted
      try { granted = readTokens(answer, Date.now()) } catch (error) {
        // 필요한 권한을 받지 못한 토큰은 남겨 두지 않는다.
        const access = (answer.body as { access_token?: unknown } | null)?.access_token
        if (typeof access === 'string') await revoke(access).catch(() => false)
        throw reasonOf(error) === 'ended' ? new AccountError('invalid_state') : error
      }
      try {
        const me = await api.get('/api/v4/me', granted.access)
        if (me.status !== 200) throw new AccountError('unavailable')
        const { solvedId, handle } = readIdentity(me.body)
        ok(await admin.rpc('connect_solved_account', {
          account: user.id, solved_id: solvedId, solved_handle: handle, access_token: await seal(granted.access, secret!), access_expires_at: granted.accessExpiresAt,
          refresh_token: await seal(granted.refresh, secret!), auto_sync: pending.autoSync,
        }))
      } catch (error) { await revoke(granted.refresh).catch(() => false); throw error }
      return json({ reason: null })
    }
    if (body?.action === 'sync') {
      const result = await syncAccount(api, tokens, {
        account,
        apply: async (events) => ok(await admin.rpc('apply_solved_events', { account: user.id, events })) as number,
        update: async (patch) => { ok(await admin.from('solved_accounts').update(patch).eq('owner', user.id)) },
        book,
        async list(solves, complete) {
          for (let i = 0; i < solves.length; i += 200) {
            ok(await admin.from('solved_solves').upsert(solves.slice(i, i + 200).map((s) => ({ owner: user.id, ...s })), { onConflict: 'owner,problemId,subId', ignoreDuplicates: true }))
          }
          if (!complete) return
          // 푼 날짜도 취소 기록도 없는 줄이 목록에서만 온 것이다. 이제 목록에 없으면 지운다.
          const now = new Set(solves.map((s) => `${s.problemId}/${s.subId}`))
          const saved = ok(await mine('solved_solves', 'problemId,subId').is('solvedAt', null).is('clearedAt', null).limit(1000)) as unknown as { problemId: number; subId: string }[]
          for (const s of saved) if (!now.has(`${s.problemId}/${s.subId}`)) ok(await admin.from('solved_solves').delete().eq('owner', user.id).eq('problemId', s.problemId).eq('subId', s.subId))
        },
        unlinked: async (limit) => (ok(await mine('solved_solves', 'problemId').gte('number', 1_000_000_000).is('link', null).limit(limit)) as unknown as { problemId: number }[]).map((row) => row.problemId),
        link: async ({ solvedId, label, link }) => { ok(await admin.from('solved_solves').update({ label, link }).eq('owner', user.id).eq('problemId', solvedId).eq('subId', '')) },
      })
      return json({ reason: null, ...result })
    }
    return json({ code: 'invalid' }, 400)
  } catch (error) {
    const reason = reasonOf(error)
    // 연결이 끝났거나 권한이 없어졌으면 허락이 거둬진 것이므로 받은 기록과 토큰을 지운다.
    if (body?.action === 'sync' && (reason === 'ended' || reason === 'scope')) await forget().catch(() => {})
    return json({ reason })
  }
})
