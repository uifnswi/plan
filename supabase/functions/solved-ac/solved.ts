/** solved.ac 공식 API v4의 문제 검색. 명세: https://backstage.solved.ac/developer/docs */
export interface ProblemQuery { tag: string; low: number; high: number; page: number }
/** number는 백준 번호. 백준에 없는 문제는 OTHER_JUDGE에 solved.ac 번호를 더한 값이고 label이 있다. link는 원본을 조회한 다음에 채운다. */
export interface FoundProblem { number: number; solvedId: number; label: string | null; link: string | null; title: string; level: number; tags: string[] }
export interface ProblemPool extends ProblemQuery {
  problems: FoundProblem[]
  /** 지금 조회하지 못해 전에 저장한 문제를 준다. */
  stale: boolean
  savedAt: string | null
  /** 이번에 받은 문제 수와 이미 풀어서 뺀 수. 조회하지 않았으면 없다. */
  received?: number
  solved?: number
}
/** rejected: solved.ac가 검색 조건을 알아듣지 못했다. */
export type Reason = 'key_required' | 'key_invalid' | 'busy' | 'unavailable' | 'rejected'
export const OTHER_JUDGE = 1_000_000_000

/** 운영자가 권한 캐시 시간. 지난 결과는 조회에 실패했을 때만 쓴다. */
export const FRESH_MS = 5 * 60_000
export const MAX_QUERIES = 12
/** 유형을 가리지 않고 난이도만으로 찾는 조건 */
export const ANY = 'any'

const code = (level: number) => `${'bsgpdr'[Math.floor((level - 1) / 5)]}${5 - ((level - 1) % 5)}`
export const whole = (value: unknown, low: number, high: number): value is number => Number.isInteger(value) && Number(value) >= low && Number(value) <= high

export function readQueries(input: unknown): ProblemQuery[] | null {
  const list = input && typeof input === 'object' ? (input as { queries?: unknown }).queries : null
  if (!Array.isArray(list) || !list.length || list.length > MAX_QUERIES) return null
  const queries = list.map((q) => q && typeof q === 'object' ? { tag: q.tag, low: q.low, high: q.high, page: q.page } : null)
  return queries.every((q) => q && typeof q.tag === 'string' && /^[a-z0-9_]{1,40}$/.test(q.tag) && whole(q.low, 1, 30) && whole(q.high, q.low, 30) && whole(q.page, 1, 10))
    ? queries as ProblemQuery[] : null
}

export const cacheKey = ({ tag, low, high, page }: ProblemQuery) => `solved4:${tag}:${low}-${high}:${page}`
/** 사용자 토큰 없는 검색은 100자, 8항까지다. 많이 풀린 문제부터 준다. */
export function searchUrl({ tag, low, high, page }: ProblemQuery) {
  const url = new URL('https://solved.ac/api/v4/problems')
  url.search = new URLSearchParams({ q: `${tag === ANY ? '' : `tag:${tag} `}tier:${code(low)}..${code(high)}`, sort: 'solved', direction: 'desc', page: String(page) }).toString()
  return url
}

export const object = (input: unknown): Record<string, unknown> => input && typeof input === 'object' ? input as Record<string, unknown> : {}
export const objects = (input: unknown) => Array.isArray(input) ? input.map(object) : []

export interface Tag { key: string; parents: string[]; names: string[] }
/** 앱의 유형을 solved.ac의 유형 목록에서 찾을 때 쓰는 이름. v4는 implementation을 impl로 부르는 것처럼 예전과 이름표가 다르다. 앞의 것을 먼저 쓴다. */
const TYPE_NAMES: Record<string, string[]> = {
  implementation: ['impl', '구현'], math: ['수학'], string: ['문자열'], bruteforcing: ['brute', '브루트포스', '완전 탐색', 'brute force'], sorting: ['sort', '정렬'],
  stack: ['스택'], queue: ['큐'], greedy: ['그리디', '탐욕법'], dp: ['다이나믹 프로그래밍', '동적 계획법', 'dynamic programming'], prefix_sum: ['누적 합'],
  binary_search: ['이분 탐색', '이진 탐색'], backtracking: ['백트래킹'], dfs: ['깊이 우선 탐색', 'depth-first search'], bfs: ['너비 우선 탐색', 'breadth-first search'],
  priority_queue: ['우선순위 큐'], two_pointer: ['두 포인터', 'two pointers'], trees: ['tree', '트리'], divide_and_conquer: ['분할 정복'],
  dijkstra: ['데이크스트라', '다익스트라', 'shortest_path', '최단 경로'], disjoint_set: ['분리 집합', 'union find', 'dsu'], bitmask: ['비트마스킹'],
  mst: ['최소 스패닝 트리', '최소 신장 트리', 'minimum spanning tree'], topological_sorting: ['위상 정렬', 'topological sort'], segtree: ['세그먼트 트리', 'segment tree'],
}
const plain = (text: string) => text.toLowerCase().replace(/알고리즘|algorithms?/g, '').replace(/[^a-z0-9가-힣]/g, '')
export function readTags(payload: unknown): Tag[] {
  return objects(object(payload).tags).flatMap((t) => {
    if (typeof t.key !== 'string' || !/^[a-z0-9_]{1,64}$/.test(t.key) || t.isMeta === true) return []
    const texts = (list: unknown) => (Array.isArray(list) ? list : []).filter((x): x is string => typeof x === 'string')
    return [{ key: t.key, parents: texts(t.parents), names: [...Object.values(object(t.names)).filter((x): x is string => typeof x === 'string'), ...texts(t.aliases)] }]
  })
}
/** 앱의 유형 이름표와 solved.ac의 이름표를 서로 바꾼다. 목록을 받지 못했으면 실제 응답에서 확인한 이름만 바꾼다. */
export function tagBook(tags: Tag[] | null) {
  const byKey = new Map((tags ?? []).map((t) => [t.key, t]))
  const toSolved = new Map<string, string>()
  for (const [type, names] of Object.entries(TYPE_NAMES)) {
    if (!tags?.length) { toSolved.set(type, { implementation: 'impl', bruteforcing: 'brute', sorting: 'sort' }[type] ?? type); continue }
    for (const name of [type, ...names]) {
      const found = byKey.get(name) ?? tags.find((t) => t.names.some((n) => plain(n) === plain(name)))
      if (found) { toSolved.set(type, found.key); break }
    }
  }
  const toApp = new Map([...toSolved].map(([type, key]) => [key, type]))
  return {
    /** solved.ac에 없는 유형이면 null */
    solved: (type: string) => (type === ANY ? ANY : toSolved.get(type) ?? (type in TYPE_NAMES ? null : type)),
    app: (key: string) => toApp.get(key) ?? key,
    /** 문제의 유형. 하위 유형만 붙은 문제도 상위 유형으로 찾을 수 있게 상위 유형을 더한다. */
    types(keys: string[]) {
      const all = new Set(keys)
      for (const key of all) for (const parent of byKey.get(key)?.parents ?? []) if (toApp.has(parent) || byKey.has(parent)) all.add(parent)
      return [...new Set([...all].filter((key) => keys.includes(key) || toApp.has(key)).map((key) => toApp.get(key) ?? key))]
    },
  }
}
export type TagBook = ReturnType<typeof tagBook>

/** 어느 사이트의 문제인지 정한다. 백준에 있으면 백준을 쓴다. 하위 문제는 번호 하나로 나타낼 수 없어 null */
export function identify(item: Record<string, unknown>) {
  const judges = objects(item.judgeIds)
  const boj = judges.find((judge) => judge.ojId === 'boj' && !judge.subId)
  const number = Number(boj?.problemId)
  if (!whole(item.problemId, 1, 1_000_000_000) || item.subId) return null
  if (whole(number, 1, OTHER_JUDGE - 1)) return { number, solvedId: item.problemId, label: null, judge: 'boj' }
  const other = judges.find((judge) => typeof judge.ojId === 'string' && judge.ojId && judge.ojId !== 'boj')
  if (!other) return null
  return { number: OTHER_JUDGE + item.problemId, solvedId: item.problemId, label: `${other.ojId} ${other.problemId}`.slice(0, 80), judge: String(other.ojId) }
}
/** 그 사이트의 한국어 제목, 다른 사이트의 한국어 제목 순서로 고른다. */
export function koreanTitle(item: Record<string, unknown>, judge?: string) {
  const titles = objects(item.titles).filter((t) => t.language === 'ko' && typeof t.title === 'string' && t.title.trim())
  const title = (titles.find((t) => t.ojId === judge) ?? titles[0])?.title
  return typeof title === 'string' ? title.trim().slice(0, 300) : null
}

export type Drop = 'judge' | 'title' | 'standard' | 'solved' | 'level' | 'tag'
/** 모르는 검색 조건은 오류 없이 무시되므로, 받은 문제가 조건에 맞는지 다시 본다. 한국어 제목이 있고 아직 풀지 않은 문제만 남긴다. */
export function readProblems(payload: unknown, query: Pick<ProblemQuery, 'low' | 'high'> & { tag?: string }, book: TagBook = tagBook(null), dropped: Partial<Record<Drop, number>> = {}): FoundProblem[] {
  const drop = (why: Drop) => { dropped[why] = (dropped[why] ?? 0) + 1; return [] }
  return objects(object(payload).problems).flatMap((item) => {
    const id = identify(item)
    const title = koreanTitle(item, id?.judge)
    const tags = book.types(objects(item.tags).filter((t) => t.isMeta !== true).map((t) => t.key).filter((key): key is string => typeof key === 'string')).slice(0, 40)
    if (item.userStatus === 'solved') return drop('solved')
    if (!whole(item.level, query.low, query.high)) return drop('level')
    if (query.tag && query.tag !== ANY && !tags.includes(query.tag)) return drop('tag')
    if (!id) return drop('judge')
    if (!title) return drop('title')
    if (item.isStandard === false) return drop('standard')
    return [{ number: id.number, solvedId: id.solvedId, label: id.label, link: null, title, level: item.level, tags }]
  })
}

/** 검색 조건에서 solved.ac가 알아듣지 못한 것 */
export const readDiagnostics = (payload: unknown) => objects(object(payload).diagnostics).map((d) => String(d.code).slice(0, 40))

export interface ProblemLink { solvedId: number; label: string; link: string }
/** 문제 하나를 조회한 결과에서 원본 사이트의 이름과 주소를 읽는다. */
export function readLink(payload: unknown, solvedId: number): ProblemLink | null {
  const item = object(payload)
  if (item.problemId !== solvedId) return null
  const judge = identify(item)?.judge
  const links = objects(item.ojLinks).filter((l) => typeof l.url === 'string' && /^https:\/\/\S+$/.test(l.url) && l.url.length <= 500 && URL.canParse(l.url))
  const found = links.find((l) => l.ojId === judge) ?? links[0]
  return found ? { solvedId, label: `${found.ojName ?? found.ojId} ${found.nativeProblemId}`.slice(0, 80), link: String(found.url) } : null
}

export class SolvedError extends Error {
  readonly reason: Reason
  constructor(reason: Reason) { super(reason); this.reason = reason }
}
/** problems 말고는 결과가 비었을 때 까닭을 찾으려고 남긴다. total은 조건에 맞는 전체 문제 수, dropped는 까닭마다 뺀 문제 수다. */
export interface SavedValue { problems: FoundProblem[]; received?: number; solved?: number; codes?: string[]; total?: number; dropped?: Partial<Record<Drop, number>> }
export interface Saved { key: string; value: SavedValue; refreshed_at: string }
export interface Sources {
  configured: boolean
  now: number
  /** 저장해 둔 결과 가운데 이름이 같은 것 */
  saved: (keys: string[]) => Promise<Saved[]>
  /** 저장해 둔 결과 전부. 조회하지 못했을 때만 읽는다. */
  allSaved: () => Promise<Saved[]>
  /** 요청 한도에서 amount만큼 쓴다. 한도를 넘으면 false */
  take: (amount: number) => Promise<boolean>
  search: (url: URL) => Promise<unknown>
  book: () => Promise<TagBook>
  save: (key: string, value: SavedValue) => Promise<void>
}

/** 5분 안에 저장한 결과는 그대로 쓰고 나머지만 조회한다. 조회하지 못한 것은 전에 저장한 문제로 채운다. */
export async function findPools(queries: ProblemQuery[], source: Sources): Promise<{ pools: ProblemPool[]; reason: Reason | null }> {
  const saved = new Map((await source.saved([...new Set(queries.map(cacheKey))])).map((row) => [row.key, row]))
  const fresh = (query: ProblemQuery) => {
    const row = saved.get(cacheKey(query))
    return row && source.now - Date.parse(row.refreshed_at) < FRESH_MS ? row : null
  }
  const wanted = [...new Map(queries.filter((q) => !fresh(q)).map((q) => [cacheKey(q), q])).values()]
  const found = new Map<string, SavedValue>()
  let reason: Reason | null = null
  if (wanted.length) {
    if (!source.configured) reason = 'key_required'
    else if (!await source.take(wanted.length)) reason = 'busy'
    else {
      const book = await source.book()
      await Promise.all(wanted.map(async (query) => {
        try {
          const tag = book.solved(query.tag)
          // solved.ac에 없는 유형은 묻지 않는다. 화면이 다른 유형에서 찾는다.
          if (!tag) { found.set(cacheKey(query), { problems: [], received: 0, solved: 0 }); return }
          const payload = await source.search(searchUrl({ ...query, tag }))
          const all = objects(object(payload).problems)
          const dropped = {}
          const problems = readProblems(payload, query, book, dropped)
          const total = object(payload).total
          const codes = readDiagnostics(payload)
          // 조건을 잘못 알아들은 빈 결과를 "문제가 없다"로 저장하지 않는다.
          if (!problems.length && codes.length) throw new SolvedError('rejected')
          const value = { problems, received: all.length, solved: all.filter((p) => p.userStatus === 'solved').length, dropped, ...(typeof total === 'number' ? { total } : {}), ...(codes.length ? { codes } : {}) }
          found.set(cacheKey(query), value)
          // 저장하지 못해도 조회 결과는 돌려준다.
          await source.save(cacheKey(query), value).catch(() => {})
        } catch (error) { reason = error instanceof SolvedError ? error.reason : 'unavailable' }
      }))
    }
  }
  let all: Saved[] | undefined
  const pools: ProblemPool[] = []
  for (const query of queries) {
    const key = cacheKey(query)
    const row = saved.get(key)
    const counts = ({ received, solved }: SavedValue) => ({ received, solved })
    if (found.has(key)) pools.push({ ...query, problems: found.get(key)!.problems, ...counts(found.get(key)!), stale: false, savedAt: null })
    else if (fresh(query)) pools.push({ ...query, problems: row!.value.problems, ...counts(row!.value), stale: false, savedAt: row!.refreshed_at })
    else {
      // 같은 조건으로 저장한 것이 없으면 난이도와 유형이 맞는 문제를 다른 결과에서 찾는다.
      all ??= row ? undefined : await source.allSaved()
      const rows = row ? [row] : all ?? []
      const matching = rows.flatMap((r) => {
        const problems = (r.value.problems ?? []).filter((p) => p.level >= query.low && p.level <= query.high && (query.tag === ANY || p.tags.includes(query.tag)))
        return problems.length ? [{ at: r.refreshed_at, problems }] : []
      })
      const problems = [...new Map(matching.flatMap((m) => m.problems).map((p) => [p.number, p])).values()]
      pools.push({ ...query, problems, stale: true, savedAt: matching.map((m) => m.at).sort()[0] ?? null })
    }
  }
  return { pools, reason }
}
