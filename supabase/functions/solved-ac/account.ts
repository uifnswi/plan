/** solved.ac 계정 연결과 풀이 기록 동기화. 저장과 요청은 밖에서 받아 Node에서도 검사한다. */
import { identify, koreanTitle, object, objects, readDiagnostics, readLink, SolvedError, tagBook, whole, type ProblemLink, type Reason, type TagBook } from './solved.ts'

/** 풀이 기록만 읽는다. 쓰기 권한은 요청하지 않는다. */
export const SCOPES = ['profile', 'solves', 'offline.access']
export const CALLBACK = '/solved/callback'
export const STATE_MS = 10 * 60_000
/** 한 번에 읽는 풀이 기록의 쪽수. 남으면 다음 요청이 이어서 읽는다. */
export const PAGES = 4
/** 푼 문제 목록을 한 번에 읽는 쪽수. 한 쪽은 50문제다. */
export const LIST_PAGES = 10
const LIST = 'list:'
/** 늦게 반영된 풀이도 찾도록 지난 동기화보다 앞선 30일을 다시 읽는다. */
const OVERLAP_MS = 30 * 86_400_000

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
const bytesOf = (text: string) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
const utf8 = (text: string) => new TextEncoder().encode(text)
export const randomText = () => base64url(crypto.getRandomValues(new Uint8Array(32)))
export const sha256 = async (text: string) => base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(text))))

/** 토큰은 앱 시크릿에서 만든 키로 암호화해 저장한다. 시크릿을 바꾸면 다시 연결해야 한다. */
const keyOf = async (secret: string) => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', utf8(`solved-token:${secret}`)), 'AES-GCM', false, ['encrypt', 'decrypt'])
export async function seal(text: string, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  return `${base64url(iv)}.${base64url(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyOf(secret), utf8(text))))}`
}
export async function unseal(text: string, secret: string) {
  const [iv = '', body = ''] = text.split('.')
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytesOf(iv) }, await keyOf(secret), bytesOf(body)))
}

/** 돌아올 주소는 이 앱의 콜백 화면만 받는다. 등록하지 않은 주소는 solved.ac가 거절한다. */
export function readRedirect(input: unknown) {
  if (typeof input !== 'string' || !URL.canParse(input)) return null
  const url = new URL(input)
  const local = url.protocol === 'http:' && url.hostname === 'localhost'
  return (url.protocol === 'https:' || local) && input === `${url.origin}${CALLBACK}` ? input : null
}
export async function authorizeUrl({ clientId, redirectUri, state, verifier }: { clientId: string; redirectUri: string; state: string; verifier: string }) {
  const url = new URL('https://solved.ac/oauth/authorize')
  url.search = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: redirectUri, scope: SCOPES.join(' '), state, code_challenge: await sha256(verifier), code_challenge_method: 'S256',
  }).toString()
  return url.href
}

export interface Tokens { access: string; refresh: string; accessExpiresAt: string }
export interface Answer { status: number; body: unknown }
/** ended: 연결이 끝나 다시 연결해야 한다. scope: 풀이 기록 권한을 받지 못했다. */
export type AccountReason = Reason | 'not_connected' | 'ended' | 'scope' | 'invalid_state'
export class AccountError extends Error {
  readonly reason: AccountReason
  constructor(reason: AccountReason) { super(reason); this.reason = reason }
}

export function readTokens({ status, body }: Answer, now: number): Tokens {
  const data = object(body)
  if (status === 429) throw new AccountError('busy')
  if (data.error === 'invalid_client') throw new AccountError('key_invalid')
  if (data.error === 'invalid_grant') throw new AccountError('ended')
  if (status !== 200 || typeof data.access_token !== 'string' || !data.access_token || !whole(data.expires_in, 1, 31_536_000)) throw new AccountError('unavailable')
  const scopes = String(data.scope ?? '').split(/\s+/)
  // 갱신 토큰은 offline.access를 받았을 때만 온다.
  if (!scopes.includes('solves') || typeof data.refresh_token !== 'string' || !data.refresh_token) throw new AccountError('scope')
  return { access: data.access_token, refresh: data.refresh_token, accessExpiresAt: new Date(now + data.expires_in * 1000).toISOString() }
}

export interface Api {
  now: () => number
  sleep: (ms: number) => Promise<void>
  /** 앱 인증으로 토큰 주소에 보낸다. */
  token: (form: Record<string, string>) => Promise<Answer>
  /** 사용자 토큰으로 읽는다. */
  get: (path: string, access: string) => Promise<Answer>
  /** 요청 한도에서 amount만큼 쓴다. 한도를 넘으면 false */
  take: (amount: number) => Promise<boolean>
}
export interface TokenStore {
  read: () => Promise<Tokens | null>
  /** 30초 동안 혼자 갱신할 권리를 얻는다. 다른 요청이 갱신 중이면 false */
  claim: () => Promise<boolean>
  save: (tokens: Tokens) => Promise<void>
  release: () => Promise<void>
}

/** 쓸 수 있는 접근 토큰. 곧 끝나면 갱신한다. rejected를 주면 그 토큰은 남은 시간과 상관없이 갱신한다. */
export async function accessToken(api: Api, store: TokenStore, rejected?: string): Promise<string> {
  const usable = (t: Tokens) => t.access !== rejected && Date.parse(t.accessExpiresAt) - api.now() > 60_000
  let tokens = await store.read()
  if (!tokens) throw new AccountError('not_connected')
  if (usable(tokens)) return tokens.access
  for (let wait = 0; !await store.claim(); wait++) {
    if (wait >= 10) throw new AccountError('busy')
    await api.sleep(1000)
    tokens = await store.read()
    if (!tokens) throw new AccountError('not_connected')
    if (usable(tokens)) return tokens.access
  }
  // 기다리는 사이 다른 요청이 새로 받았을 수 있다. 쓴 갱신 토큰을 다시 보내면 연결이 끊긴다.
  tokens = await store.read()
  if (!tokens) throw new AccountError('not_connected')
  if (usable(tokens)) { await store.release(); return tokens.access }
  try {
    const next = readTokens(await api.token({ grant_type: 'refresh_token', refresh_token: tokens.refresh }), api.now())
    await store.save(next)
    return next.access
  } catch (error) {
    await store.release()
    throw error
  }
}

/** 사용자 권한으로 읽는다. 토큰이 거절되면 한 번만 갱신해 다시 읽는다. */
export function reader(api: Api, store: TokenStore) {
  let access: string | undefined
  return async (path: string): Promise<unknown> => {
    access ??= await accessToken(api, store)
    let answer = await api.get(path, access)
    if (answer.status === 401) {
      access = await accessToken(api, store, access)
      answer = await api.get(path, access)
    }
    if (answer.status === 200) return answer.body
    const code = object(object(answer.body).error).code
    throw new AccountError(answer.status === 429 ? 'busy' : answer.status === 403 && code === 'INSUFFICIENT_SCOPE' ? 'scope' : 'unavailable')
  }
}

export interface Identity { solvedId: number; handle: string }
export function readIdentity(body: unknown): Identity {
  const { id, handle } = object(body)
  if (!whole(id, 1, 2_147_483_647) || typeof handle !== 'string' || !handle || handle.length > 64) throw new AccountError('unavailable')
  return { solvedId: id, handle }
}

export interface ListedSolve { problemId: number; subId: string; number: number | null; title: string; label: string | null; level: number }
export interface SolveEvent extends ListedSolve { at: string; solved: boolean }
function describe(problem: Record<string, unknown>): ListedSolve | null {
  if (!whole(problem.problemId, 1, 2_147_483_647)) return null
  const id = identify(problem)
  const any = objects(problem.titles).find((t) => typeof t.title === 'string' && t.title.trim())?.title
  const first = objects(problem.judgeIds)[0]
  return {
    problemId: problem.problemId, subId: typeof problem.subId === 'string' ? problem.subId.slice(0, 40) : '', number: id?.number ?? null,
    title: koreanTitle(problem, id?.judge) ?? (typeof any === 'string' ? any.trim().slice(0, 300) : '제목 없음'),
    label: id ? id.label : first ? `${first.ojId} ${first.problemId}${first.subId ? ` ${first.subId}` : ''}`.slice(0, 80) : `solved.ac ${problem.problemId}`,
    level: whole(problem.level, 0, 31) ? problem.level : 0,
  }
}
export function readFeed(body: unknown): { events: SolveEvent[]; next: string | null; oldest: number } {
  const page = object(body)
  if (!Array.isArray(page.events)) throw new AccountError('unavailable')
  const list = objects(page.events)
  const times = list.map((e) => Date.parse(String(e.occurredAt))).filter(Number.isFinite)
  const events = list.flatMap((e): SolveEvent[] => {
    const problem = describe(object(e.problem))
    const at = Date.parse(String(e.occurredAt))
    if ((e.type !== 'solved' && e.type !== 'unsolved') || !Number.isFinite(at) || !problem) return []
    return [{ ...problem, at: new Date(at).toISOString(), solved: e.type === 'solved' }]
  })
  return { events, next: typeof page.nextCursor === 'string' && page.nextCursor ? page.nextCursor : null, oldest: times.length ? Math.min(...times) : Infinity }
}

/** 이 사용자가 푼 문제의 목록 한 쪽. 조건이 무시되면 모든 문제가 오므로, 푼 문제라는 표시가 있거나 전체 수가 프로필과 같을 때만 믿는다. */
export function readSolvedPage(body: unknown, solvedCount: number | null): { solves: ListedSolve[]; last: boolean } | null {
  const page = object(body)
  const items = objects(page.problems)
  if (!Array.isArray(page.problems) || readDiagnostics(body).length) return null
  const same = solvedCount !== null && page.total === solvedCount
  const mine = items.filter((item) => item.userStatus === 'solved' || (same && !item.userStatus))
  if (items.length && !mine.length) return null
  const size = whole(page.pageSize, 1, 1000) ? page.pageSize : 50
  return { solves: mine.flatMap((item) => describe(item) ?? []), last: items.length < size }
}

export interface Account { solvedId: number; syncedAt: string | null; cursor: string | null; tier: number | null; tierAt: string }
export interface SyncStore {
  account: () => Promise<Account | null>
  /** 저장하고 새로 끝낸 일정 수를 돌려준다. */
  apply: (events: SolveEvent[]) => Promise<number>
  update: (patch: Record<string, unknown>) => Promise<void>
  book: () => Promise<TagBook>
  /** 날짜를 모르는 푼 문제를 저장한다. 날짜가 있는 기록은 바꾸지 않는다. complete면 목록에서 빠진 것을 지운다. */
  list: (solves: ListedSolve[], complete: boolean) => Promise<void>
  /** 아직 원본 주소를 모르는 다른 사이트의 풀이 */
  unlinked: (limit: number) => Promise<number[]>
  link: (link: ProblemLink) => Promise<void>
}
/** events는 날짜가 있는 풀이 기록의 수, listed는 푼 문제 목록의 수. 목록을 읽지 못했으면 null */
export interface SyncResult { more: boolean; completed: number; events: number; listed: number | null }

/** 티어와 풀이 기록을 불러온다. 오래된 기록이 많으면 more가 true이고, 다시 부르면 이어서 읽는다. */
export async function syncAccount(api: Api, tokens: TokenStore, store: SyncStore): Promise<SyncResult> {
  const account = await store.account()
  if (!account) throw new AccountError('not_connected')
  // 기본 요청 한 번은 1단위이고 한도는 검색(3단위)을 1로 센다.
  if (!await api.take(Math.ceil((PAGES + 3) / 3))) throw new AccountError('busy')
  const get = reader(api, tokens)
  const me = readIdentity(await get('/api/v4/me'))
  // 토큰의 주인이 연결한 계정과 다르면 쓰지 않는다.
  if (me.solvedId !== account.solvedId) throw new AccountError('ended')
  const user = `/api/v4/users/${encodeURIComponent(me.handle)}`
  let solvedCount: number | null = null
  if (!account.cursor) {
    const [profile, progress] = [object(await get(user)), object(await get('/api/v4/me/tag-progress'))]
    if (profile.id !== me.solvedId) throw new AccountError('unavailable')
    const tier = whole(profile.tier, 0, 31) ? profile.tier : null
    solvedCount = whole(profile.solvedCount, 0, 2_147_483_647) ? profile.solvedCount : null
    const book = await store.book().catch(() => tagBook(null))
    await store.update({
      handle: me.handle, tier, rating: whole(profile.rating, 0, 2_147_483_647) ? profile.rating : null, solvedCount,
      tierAt: tier === account.tier ? account.tierAt : new Date(api.now()).toISOString(),
      tagSolved: Object.fromEntries(objects(progress.items).flatMap((i) => typeof i.key === 'string' && whole(i.solved, 1, 1_000_000) ? [[book.app(i.key), i.solved]] : [])),
    })
  }
  const until = account.syncedAt ? Date.parse(account.syncedAt) - OVERLAP_MS : -Infinity
  const startedAt = new Date(api.now()).toISOString()
  let cursor = account.cursor
  let completed = 0
  let count = 0
  for (let page = 0; page < PAGES && !cursor?.startsWith(LIST); page++) {
    const query = new URLSearchParams({ limit: '500', ...(cursor ? { before: cursor } : {}) })
    const { events, next, oldest } = readFeed(await get(`${user}/activity/feed?${query}`))
    completed += await store.apply(events)
    count += events.length
    // 같은 곳을 가리키면 끝으로 본다.
    const done = !next || next === cursor || oldest < until
    cursor = done ? null : next
    await store.update(done ? { cursor, syncedAt: startedAt } : { cursor })
    if (done) break
  }
  let listed: number | null = null
  if (!cursor || cursor.startsWith(LIST)) {
    const first = Number(cursor?.slice(LIST.length) || 1)
    const list = await readList(api, get, store, me.handle, first, solvedCount).catch(() => null)
    listed = list?.count ?? null
    const next = list?.next ? `${LIST}${list.next}` : null
    if (next !== cursor) await store.update({ cursor: next })
    cursor = next
  }
  if (!cursor) await findLinks(api, get, store).catch(() => {})
  return { more: cursor !== null, completed, events: count, listed }
}

/** 활동 기록에 없는 예전 풀이도 알 수 있게 푼 문제의 목록을 읽는다. 목록에는 푼 날짜가 없다. */
async function readList(api: Api, get: (path: string) => Promise<unknown>, store: SyncStore, handle: string, first: number, solvedCount: number | null) {
  // 검색 조건에 그대로 넣을 수 있는 사용자 ID만 쓴다.
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(handle)) return null
  const solves: ListedSolve[] = []
  for (let page = first; ; page++) {
    const stop = page >= first + LIST_PAGES
    if (stop || !await api.take(1)) {
      await store.list(solves, false)
      if (!stop && page === first) return null
      return { count: solves.length, next: page }
    }
    const found = readSolvedPage(await get(`/api/v4/problems?${new URLSearchParams({ q: `solved_by:${handle}`, sort: 'id', direction: 'asc', page: String(page) })}`), solvedCount)
    if (!found) return null
    solves.push(...found.solves)
    if (found.last) {
      await store.list(solves, first === 1)
      return { count: solves.length, next: null }
    }
  }
}

/** 백준이 아닌 풀이의 원본 주소를 조금씩 채운다. 실패해도 동기화는 끝난 것이다. */
async function findLinks(api: Api, get: (path: string) => Promise<unknown>, store: SyncStore) {
  const ids = await store.unlinked(6)
  if (!ids.length || !await api.take(Math.ceil(ids.length / 3))) return
  for (const id of ids) {
    const link = readLink(await get(`/api/v4/problems/${id}`), id)
    if (link) await store.link(link)
  }
}

export const reasonOf = (error: unknown): AccountReason => error instanceof AccountError || error instanceof SolvedError ? error.reason : 'unavailable'
