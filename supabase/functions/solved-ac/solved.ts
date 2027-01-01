/** solved.ac 공식 API v4의 문제 검색. 명세: https://backstage.solved.ac/developer/docs */
export interface ProblemQuery { tag: string; low: number; high: number; page: number }
/** number는 백준 번호. 백준에 없는 문제는 OTHER_JUDGE에 solved.ac 번호를 더한 값이고 label이 있다. link는 원본을 조회한 다음에 채운다. */
export interface FoundProblem { number: number; solvedId: number; label: string | null; link: string | null; title: string; level: number; tags: string[] }
export interface ProblemPool extends ProblemQuery {
  problems: FoundProblem[]
  /** 지금 조회하지 못해 전에 저장한 문제를 준다. */
  stale: boolean
  savedAt: string | null
}
export type Reason = 'key_required' | 'key_invalid' | 'busy' | 'unavailable'
export const OTHER_JUDGE = 1_000_000_000

/** 운영자가 권한 캐시 시간. 지난 결과는 조회에 실패했을 때만 쓴다. */
export const FRESH_MS = 5 * 60_000
export const MAX_QUERIES = 12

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
  url.search = new URLSearchParams({ q: `tag:${tag} tier:${code(low)}..${code(high)}`, sort: 'solved', direction: 'desc', page: String(page) }).toString()
  return url
}

export const object = (input: unknown): Record<string, unknown> => input && typeof input === 'object' ? input as Record<string, unknown> : {}
export const objects = (input: unknown) => Array.isArray(input) ? input.map(object) : []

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

/** 모르는 검색 조건은 오류 없이 무시되므로, 받은 문제가 조건에 맞는지 다시 본다. 한국어 제목이 있고 아직 풀지 않은 문제만 남긴다. */
export function readProblems(payload: unknown, query: Pick<ProblemQuery, 'low' | 'high'> & { tag?: string }): FoundProblem[] {
  return objects(object(payload).problems).flatMap((item) => {
    const id = identify(item)
    const title = koreanTitle(item, id?.judge)
    const tags = objects(item.tags).filter((t) => t.isMeta !== true).map((t) => t.key).filter((key): key is string => typeof key === 'string').slice(0, 40)
    if (!id || !title || item.isStandard === false || item.userStatus === 'solved') return []
    if (!whole(item.level, query.low, query.high) || (query.tag && !tags.includes(query.tag))) return []
    return [{ number: id.number, solvedId: id.solvedId, label: id.label, link: null, title, level: item.level, tags }]
  })
}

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
export interface Saved { key: string; value: { problems: FoundProblem[] }; refreshed_at: string }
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
  save: (key: string, value: { problems: FoundProblem[] }) => Promise<void>
}

/** 5분 안에 저장한 결과는 그대로 쓰고 나머지만 조회한다. 조회하지 못한 것은 전에 저장한 문제로 채운다. */
export async function findPools(queries: ProblemQuery[], source: Sources): Promise<{ pools: ProblemPool[]; reason: Reason | null }> {
  const saved = new Map((await source.saved([...new Set(queries.map(cacheKey))])).map((row) => [row.key, row]))
  const fresh = (query: ProblemQuery) => {
    const row = saved.get(cacheKey(query))
    return row && source.now - Date.parse(row.refreshed_at) < FRESH_MS ? row : null
  }
  const wanted = [...new Map(queries.filter((q) => !fresh(q)).map((q) => [cacheKey(q), q])).values()]
  const found = new Map<string, FoundProblem[]>()
  let reason: Reason | null = null
  if (wanted.length) {
    if (!source.configured) reason = 'key_required'
    else if (!await source.take(wanted.length)) reason = 'busy'
    else await Promise.all(wanted.map(async (query) => {
      try {
        const problems = readProblems(await source.search(searchUrl(query)), query)
        found.set(cacheKey(query), problems)
        // 저장하지 못해도 조회 결과는 돌려준다.
        await source.save(cacheKey(query), { problems }).catch(() => {})
      } catch (error) { reason = error instanceof SolvedError ? error.reason : 'unavailable' }
    }))
  }
  let all: Saved[] | undefined
  const pools: ProblemPool[] = []
  for (const query of queries) {
    const key = cacheKey(query)
    const row = saved.get(key)
    if (found.has(key)) pools.push({ ...query, problems: found.get(key)!, stale: false, savedAt: null })
    else if (fresh(query)) pools.push({ ...query, problems: row!.value.problems, stale: false, savedAt: row!.refreshed_at })
    else {
      // 같은 조건으로 저장한 것이 없으면 난이도와 유형이 맞는 문제를 다른 결과에서 찾는다.
      all ??= row ? undefined : await source.allSaved()
      const rows = row ? [row] : all ?? []
      const matching = rows.flatMap((r) => {
        const problems = r.value.problems.filter((p) => p.level >= query.low && p.level <= query.high && p.tags.includes(query.tag))
        return problems.length ? [{ at: r.refreshed_at, problems }] : []
      })
      const problems = [...new Map(matching.flatMap((m) => m.problems).map((p) => [p.number, p])).values()]
      pools.push({ ...query, problems, stale: true, savedAt: matching.map((m) => m.at).sort()[0] ?? null })
    }
  }
  return { pools, reason }
}
