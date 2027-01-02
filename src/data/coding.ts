/** 코딩테스트 문제 추천의 규칙. 난이도와 유형은 solved.ac의 값을 쓴다. 화면과 예시 저장소가 함께 쓴다. */
import { addDays, toMinutes, toTime, weekStart, weekdayOf } from '../lib/date.ts'
import type { BaekjoonProblem, CodingSettings, ExternalSolve, FixedEvent, FoundProblem, ProblemAttempt, ProblemKind, ProblemPool, ProblemQuery, ProblemResult, Project, Settings, SolvedAccount, StudyTask, Subject } from './types'

const TIERS = ['브론즈', '실버', '골드', '플래티넘', '다이아몬드', '루비']
const STEPS = ['V', 'IV', 'III', 'II', 'I']
/** 연결한 계정에서 추천에 쓰는 값 */
export type SolvedLevel = Pick<SolvedAccount, 'tier' | 'tierAt' | 'tagSolved'> | null
/** 0은 난이도나 티어가 없는 것, 31은 마스터다. */
export const tierName = (tier: number | null) => (!tier ? '티어 없음' : tier > 30 ? '마스터' : levelName(tier))
/** 1000번, 정올 1234 */
export const problemName = (problem: { number: number | null; label?: string | null }) => problem.label ?? `${problem.number}번`
/** 1은 브론즈 V, 30은 루비 I */
export const levelName = (level: number) => `${TIERS[Math.floor((level - 1) / 5)]} ${STEPS[(level - 1) % 5]}`
/** "백준 실버 3", "골드 IV"처럼 적은 글에서 읽는다. 읽을 수 없으면 null */
export function parseLevel(text: string) {
  const found = /(브론즈|실버|골드|플래티넘|플래|다이아몬드|다이아|루비|bronze|silver|gold|platinum|diamond|ruby)\s*(IV|V|I{1,3}|[1-5])(?![\dIV])/i.exec(text)
  if (!found) return null
  const name = found[1]!.toLowerCase()
  const tier = ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'ruby'].indexOf(name)
  const step = STEPS.indexOf(found[2]!.toUpperCase())
  return (tier >= 0 ? tier : TIERS.findIndex((t) => t.startsWith(name))) * 5 + (step >= 0 ? step : 5 - Number(found[2])) + 1
}
export const levelOf = (problem: Pick<BaekjoonProblem, 'level' | 'difficulty'>) => problem.level ?? parseLevel(problem.difficulty)

export const LANGUAGES = ['Python', 'Java', 'C++', 'C', 'JavaScript', 'Kotlin', 'Swift', 'Go', 'Rust', 'C#']
export const DEFAULT_LEVEL = 4
/** 유형을 가리지 않고 난이도만으로 찾는 조건. Edge Function의 ANY와 같다. */
export const ANY_TYPE = 'any'

/** 추천에 쓰는 유형. from은 이 유형을 처음 만나기 좋은 난이도다. */
export const TYPES: { key: string; name: string; from: number; about: string }[] = [
  { key: 'implementation', name: '구현', from: 1, about: '문제에 적힌 순서를 그대로 코드로 옮겨요.' },
  { key: 'math', name: '수학', from: 1, about: '공식이나 숫자의 규칙을 찾아 계산해요.' },
  { key: 'string', name: '문자열', from: 2, about: '글자를 자르고, 세고, 비교해요.' },
  { key: 'bruteforcing', name: '완전 탐색', from: 4, about: '가능한 경우를 빠짐없이 모두 해 봐요.' },
  { key: 'sorting', name: '정렬', from: 5, about: '크기나 이름 순서로 늘어놓고 풀어요.' },
  { key: 'stack', name: '스택', from: 7, about: '나중에 넣은 것을 먼저 꺼내요. 괄호 짝 맞추기에 써요.' },
  { key: 'queue', name: '큐', from: 7, about: '줄을 서듯 먼저 넣은 것을 먼저 꺼내요.' },
  { key: 'greedy', name: '그리디', from: 7, about: '매 순간 가장 좋아 보이는 것을 골라요.' },
  { key: 'dp', name: '동적 계획법', from: 8, about: '작은 문제의 답을 적어 두고 큰 문제에 다시 써요.' },
  { key: 'prefix_sum', name: '누적 합', from: 8, about: '앞에서부터 더한 값을 적어 두고 구간의 합을 바로 구해요.' },
  { key: 'binary_search', name: '이분 탐색', from: 8, about: '찾을 범위를 절반씩 줄여요.' },
  { key: 'backtracking', name: '백트래킹', from: 8, about: '해 보다가 안 되는 길이면 되돌아와 다른 길로 가요.' },
  { key: 'dfs', name: '깊이 우선 탐색', from: 9, about: '한 길을 끝까지 가 본 다음 다른 길로 가요.' },
  { key: 'bfs', name: '너비 우선 탐색', from: 9, about: '가까운 곳부터 차례로 퍼져 나가요. 가장 짧은 길을 찾을 때 써요.' },
  { key: 'priority_queue', name: '우선순위 큐', from: 9, about: '가장 크거나 작은 것부터 꺼내요.' },
  { key: 'two_pointer', name: '두 포인터', from: 10, about: '두 위치를 옮겨 가며 알맞은 구간을 찾아요.' },
  { key: 'trees', name: '트리', from: 10, about: '가계도처럼 가지가 갈라지는 구조를 다뤄요.' },
  { key: 'divide_and_conquer', name: '분할 정복', from: 10, about: '문제를 반으로 나눠 풀고 답을 합쳐요.' },
  { key: 'dijkstra', name: '최단 경로', from: 12, about: '길마다 걸리는 값이 다를 때 가장 적게 드는 길을 찾아요.' },
  { key: 'disjoint_set', name: '분리 집합', from: 12, about: '둘이 같은 무리인지 빠르게 확인해요.' },
  { key: 'bitmask', name: '비트마스킹', from: 12, about: '켜고 끈 상태를 숫자 하나에 담아요.' },
  { key: 'mst', name: '최소 신장 트리', from: 12, about: '모든 곳을 가장 적은 값으로 이어요.' },
  { key: 'topological_sorting', name: '위상 정렬', from: 13, about: '먼저 해야 할 일의 순서를 정해요.' },
  { key: 'segtree', name: '세그먼트 트리', from: 15, about: '값이 자주 바뀌어도 구간의 합이나 최솟값을 빠르게 구해요.' },
]
const typeOf = new Map(TYPES.map((t) => [t.key, t]))
/** 화면에 쓰는 유형 이름. 이름을 모르는 유형은 세기만 한다. */
export function typeNames(tags: string[]) {
  const names = tags.flatMap((key) => typeOf.get(key)?.name ?? [])
  const rest = tags.length - names.length
  return names.length ? `${names.join(', ')}${rest ? ` 외 ${rest}개` : ''}` : tags.length ? '추천에 쓰지 않는 유형' : '유형 없음'
}
/** 직접 적은 유형도 이름이 같으면 기록을 세는 데 쓴다. */
const tagsOf = (problem: Pick<BaekjoonProblem, 'tags' | 'category'>) =>
  problem.tags?.length ? problem.tags : TYPES.filter((t) => problem.category.replace(/\s/g, '').includes(t.name.replace(/\s/g, ''))).map((t) => t.key)

export const KINDS: Record<ProblemKind, { name: string; share: number }> = {
  review: { name: '복습', share: 0.2 }, fit: { name: '적정', share: 0.6 }, stretch: { name: '도전', share: 0.2 },
}
export const RESULTS: Record<ProblemResult, { name: string; about: string; score: number }> = {
  alone: { name: '혼자 해결', about: '도움 없이 맞혔어요.', score: 1 },
  hint: { name: '힌트 참고', about: '힌트나 유형만 보고 맞혔어요.', score: 0.6 },
  solution: { name: '해설 참고', about: '풀이를 읽고 나서 맞혔어요.', score: 0.2 },
  failed: { name: '해결 실패', about: '아직 맞히지 못했어요.', score: 0 },
}
/** 혼자 풀었거나 힌트만 본 풀이를 성공으로 센다. */
export const isSuccess = (result: ProblemResult) => result === 'alone' || result === 'hint'

const inOrder = (a: ProblemAttempt, b: ProblemAttempt) => a.triedOn.localeCompare(b.triedOn) || a.createdAt.localeCompare(b.createdAt)

/** 추천의 시작점. 티어를 쓰기로 했고 티어가 있으면 티어, 아니면 직접 정한 실력이다. */
export const usesTier = (settings: Pick<CodingSettings, 'useTier'>, solved: SolvedLevel | undefined) => Boolean(settings.useTier && solved?.tier)
/** 정한 실력이나 solved.ac 티어에서 시작해 그 뒤의 풀이로 조금씩 옮긴 지금 실력. 티어가 바뀌면 그 티어에서 다시 시작한다. 어려운 문제를 풀면 더 오르고 쉬운 문제를 못 풀면 더 내린다. */
export function estimateLevel(settings: Pick<CodingSettings, 'currentLevel' | 'levelSetAt' | 'useTier'>, problems: BaekjoonProblem[], attempts: ProblemAttempt[], solved?: SolvedLevel) {
  const byNumber = new Map(problems.map((p) => [p.number, p]))
  const tiered = usesTier(settings, solved)
  const since = Date.parse(tiered ? solved!.tierAt : settings.levelSetAt)
  let level = tiered ? Math.min(solved!.tier!, 30) : settings.currentLevel ?? DEFAULT_LEVEL
  for (const attempt of [...attempts].sort(inOrder)) {
    const problem = byNumber.get(attempt.number)
    const difficulty = problem && levelOf(problem)
    if (!difficulty || Date.parse(attempt.createdAt) < since) continue
    const expected = 1 / (1 + 10 ** ((difficulty - level) / 4))
    level = Math.min(30, Math.max(1, level + 1.2 * (RESULTS[attempt.result].score - expected)))
  }
  return level
}

export interface TypeRecord { key: string; name: string; tried: number; succeeded: number; /** 결과를 점수로 바꾼 평균. 기록이 적으면 0.5에 가깝다. */ score: number }
/** 유형마다 푼 기록. 한 문제에 유형이 여럿이면 모두에 센다. */
export function typeRecords(problems: BaekjoonProblem[], attempts: ProblemAttempt[]): TypeRecord[] {
  const byNumber = new Map(problems.map((p) => [p.number, p]))
  const sums = new Map<string, { tried: number; succeeded: number; score: number }>()
  for (const { number, result } of attempts) {
    const problem = byNumber.get(number)
    for (const key of problem ? tagsOf(problem) : []) {
      if (!typeOf.has(key)) continue
      const sum = sums.get(key) ?? { tried: 0, succeeded: 0, score: 0 }
      sums.set(key, { tried: sum.tried + 1, succeeded: sum.succeeded + Number(isSuccess(result)), score: sum.score + RESULTS[result].score })
    }
  }
  return TYPES.flatMap(({ key, name }) => {
    const sum = sums.get(key)
    return sum ? [{ key, name, tried: sum.tried, succeeded: sum.succeeded, score: (sum.score + 1) / (sum.tried + 2) }] : []
  }).sort((a, b) => b.tried - a.tried)
}
/** 두 번 이상 풀었는데 점수가 절반보다 낮은 유형. 가장 약한 것부터 */
export const weakTypes = (records: TypeRecord[]) => records.filter((r) => r.tried >= 2 && r.score < 0.5).sort((a, b) => a.score - b.score)

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))
/** 종류마다 고를 난이도. 적정은 목표를 넘지 않고, 도전은 목표보다 두 단계까지만 높다. */
export function levelRange(kind: ProblemKind, level: number, target: number): { low: number; high: number } {
  const now = clamp(Math.round(level), 1, target)
  const [low, high, top] = kind === 'review' ? [now - 4, now - 2, target] : kind === 'fit' ? [now - 1, now + 1, target] : [now + 2, now + 4, target + 2]
  const end = clamp(high, 1, Math.min(30, top))
  return { low: clamp(low, 1, end), high: end }
}

/** 한 주에 이미 배정한 문제까지 더해 20:60:20에 가장 가까워지는 종류를 차례로 고른다. */
export function weekKinds(assigned: Record<ProblemKind, number>, count: number): ProblemKind[] {
  const now = { ...assigned }
  return Array.from({ length: count }, () => {
    const total = now.review + now.fit + now.stretch + 1
    const lack = (kind: ProblemKind) => Math.round((KINDS[kind].share * total - now[kind]) * 1000)
    const next = (['fit', 'review', 'stretch'] as const).reduce((best, kind) => (lack(kind) > lack(best) ? kind : best))
    now[next]++
    return next
  })
}

export interface ProblemSlot { date: string; startTime: string }
export interface SlotSource {
  project: Pick<Project, 'startDate' | 'endDate' | 'availableMinutes' | 'dayLimits'>
  settings: Pick<Settings, 'restWeekdays' | 'restDates'>
  subjects: Pick<Subject, 'id' | 'examDate' | 'archivedAt'>[]
  tasks: StudyTask[]
  fixedEvents: FixedEvent[]
}
/** from부터 days일 동안 하루 perDay문제씩 빈 시간을 찾는다. 쉬는 날은 세지 않고 건너뛴다. 저장할 때 서버가 같은 조건을 다시 검사한다. */
export function findSlots(source: SlotSource, { subjectId, from, days, perDay, startTime, minutes, assigned }:
  { subjectId: string; from: string; days: number; perDay: number; startTime: string; minutes: number; /** 날짜마다 이미 배정한 문제 수 */ assigned: Map<string, number> }) {
  const subject = source.subjects.find((s) => s.id === subjectId)
  const last = subject?.examDate && subject.examDate < source.project.endDate ? subject.examDate : source.project.endDate
  const archived = new Set(source.subjects.filter((s) => s.archivedAt).map((s) => s.id))
  const slots: ProblemSlot[] = []
  /** 시간이 모자라 넣지 못한 문제 수 */
  let missing = 0
  let left = days
  for (let date = from < source.project.startDate ? source.project.startDate : from; left > 0 && date <= last; date = addDays(date, 1)) {
    if (source.settings.restWeekdays.includes(weekdayOf(date)) || source.settings.restDates.includes(date)) continue
    left--
    const tasks = source.tasks.filter((t) => t.date === date && (t.done || !archived.has(t.subjectId)))
    const busy = [
      ...tasks.map((t) => [toMinutes(t.startTime), toMinutes(t.startTime) + t.plannedMinutes] as const),
      ...source.fixedEvents.filter((e) => e.date === date).map((e) => [toMinutes(e.startTime), toMinutes(e.endTime)] as const),
    ].sort((a, b) => a[0] - b[0])
    const room = Math.min(source.project.availableMinutes?.[weekdayOf(date)] ?? 1440, source.project.dayLimits?.[date] ?? 1440)
    let planned = tasks.reduce((sum, t) => sum + t.plannedMinutes, 0)
    let at = toMinutes(startTime)
    for (let n = assigned.get(date) ?? 0; n < perDay; n++) {
      for (const [start, end] of busy) if (at < end && start < at + minutes) at = end
      if (at + minutes >= 1440 || planned + minutes > room) { missing += perDay - n; break }
      slots.push({ date, startTime: toTime(at) })
      planned += minutes
      at += minutes
    }
  }
  return { slots, missing }
}

export interface PlannedProblem extends ProblemSlot { kind: ProblemKind; query: ProblemQuery }
export interface ProblemChoice extends PlannedProblem { problem: FoundProblem }
/** 한 번에 물어볼 수 있는 조건의 수. Edge Function의 한도와 같다. */
const MAX_TYPES_PER_KIND = 4

interface PlanInput { settings: CodingSettings; problems: BaekjoonProblem[]; attempts: ProblemAttempt[]; slots: ProblemSlot[]; solved?: SolvedLevel }
/** 자리마다 종류, 유형, 난이도를 정한다. 아직 문제는 고르지 않는다. */
export function planProblems({ settings, problems, attempts, slots, solved }: PlanInput): PlannedProblem[] {
  const level = estimateLevel(settings, problems, attempts, solved)
  const records = new Map(typeRecords(problems, attempts).map((r) => [r.key, r]))
  const weak = weakTypes([...records.values()]).map((r) => r.key)
  const picked = settings.mode === 'pick' ? settings.tags : settings.mode === 'weak' ? weak : []
  const allowed = TYPES.filter((t) => picked.includes(t.key))
  const pool = allowed.length ? allowed : TYPES

  // 최근에 배정한 유형은 잠시 뒤로 미뤄 골고루 나오게 한다.
  const used = new Map<string, number>()
  const use = (key: string, n = 1) => used.set(key, (used.get(key) ?? 0) + n)
  for (const p of problems.filter((x) => x.assignedFor).sort((a, b) => b.assignedFor!.localeCompare(a.assignedFor!)).slice(0, 10)) {
    for (const key of p.tags ?? []) use(key, 0.5)
  }
  const perKind = new Map<ProblemKind, Set<string>>()
  const choose = (kind: ProblemKind) => {
    const range = levelRange(kind, level, settings.targetLevel)
    const near = pool.filter((t) => t.from <= range.high)
    const tried = kind === 'review' ? near.filter((t) => records.has(t.key) || solved?.tagSolved[t.key]) : []
    const open = tried.length ? tried : near.length ? near : pool
    const asked = perKind.get(kind) ?? new Set<string>()
    const options = asked.size >= MAX_TYPES_PER_KIND ? open.filter((t) => asked.has(t.key)) : open
    const order = (t: (typeof TYPES)[number]) => (used.get(t.key) ?? 0) + (records.get(t.key)?.score ?? 0.5) * 2
    const type = options.reduce((best, t) => (order(t) < order(best) || (order(t) === order(best) && t.from > best.from) ? t : best))
    perKind.set(kind, asked.add(type.key))
    use(type.key)
    // 자주 막히는 유형은 한 단계 쉬운 문제부터 푼다.
    const easier = (records.get(type.key)?.tried ?? 0) >= 3 && weak.includes(type.key) ? 1 : 0
    return { tag: type.key, page: 1, ...levelRange(kind, level - easier, settings.targetLevel) }
  }

  const weeks = new Map<string, ProblemSlot[]>()
  for (const slot of slots) weeks.set(weekStart(slot.date), [...(weeks.get(weekStart(slot.date)) ?? []), slot])
  return [...weeks].flatMap(([week, days]) => {
    const assigned = { review: 0, fit: 0, stretch: 0 }
    for (const p of problems) if (p.kind && p.assignedFor && weekStart(p.assignedFor) === week) assigned[p.kind]++
    return weekKinds(assigned, days.length).map((kind, i) => ({ ...days[i]!, kind, query: choose(kind) }))
  })
}

const sameQuery = (a: ProblemQuery, b: ProblemQuery) => a.tag === b.tag && a.low === b.low && a.high === b.high
/** 조건에 맞고 아직 쓰지 않은 문제 하나. 많이 풀린 순서의 앞쪽에서 고르므로 늘 같은 문제가 나오지는 않는다. */
export function pickProblem(plan: PlannedProblem, pools: ProblemPool[], skip: ReadonlySet<number>, random: () => number = Math.random): FoundProblem | null {
  const free = (list: ProblemPool[]) => [...new Map(list.flatMap((p) => p.problems).filter((p) => !skip.has(p.number)).map((p) => [p.number, p])).values()]
  const exact = free(pools.filter((p) => sameQuery(p, plan.query)))
  // 그 유형이 다 떨어졌으면 난이도만 맞는 다른 유형에서 고른다.
  const options = exact.length ? exact : free(pools).filter((p) => p.level >= plan.query.low && p.level <= plan.query.high)
  return options[Math.floor(random() * Math.min(options.length, 12))] ?? null
}
export function choosePicks(plans: PlannedProblem[], pools: ProblemPool[], known: Iterable<number>, random?: () => number): ProblemChoice[] {
  const skip = new Set(known)
  return plans.flatMap((plan) => {
    const problem = pickProblem(plan, pools, skip, random)
    if (!problem) return []
    skip.add(problem.number)
    return [{ ...plan, problem }]
  })
}

interface SolveSource { problems: BaekjoonProblem[]; attempts?: ProblemAttempt[]; solves?: ExternalSolve[]; /** 처음 연결한 날 */ startedOn?: string | null }
/** 날짜마다 푼 문제. 앱과 solved.ac에서 같은 문제를 풀었으면 한 번만 센다. 연결하기 전에 밖에서 푼 문제는 지난 목표 달성이 바뀌지 않게 세지 않는다. */
export function solvedByDate({ problems, attempts = [], solves = [], startedOn }: SolveSource, from: string, to: string) {
  const days = new Map<string, Set<number | string>>()
  const add = (date: string | null, key: number | string) => { if (date && date >= from && date <= to) days.set(date, (days.get(date) ?? new Set()).add(key)) }
  const counted = (date: string | null) => Boolean(date && startedOn && date >= startedOn)
  // 직접 푼 날짜를 적은 문제는 그 날짜만 쓴다.
  const own = new Set(problems.filter((p) => p.solvedOn && !p.solvedSynced).map((p) => p.number))
  for (const a of attempts) if (a.result !== 'failed') add(a.triedOn, a.number)
  for (const p of problems) if (!p.solvedSynced || counted(p.solvedOn)) add(p.solvedOn, p.number)
  for (const s of solves) if (counted(s.solvedOn) && !own.has(s.number ?? -1)) add(s.solvedOn, s.number ?? `${s.problemId}/${s.subId}`)
  return days
}

export interface SolvedRecord { key: string; /** solved.ac가 날짜를 주지 않았으면 null */ solvedOn: string | null; problem?: BaekjoonProblem; external?: ExternalSolve }
/** 전체 풀이 기록. 앱에 있는 문제는 앱의 기록을 쓰고, 나머지는 solved.ac에서 불러온 것이다. 최근에 푼 것부터, 날짜를 모르는 것은 어려운 것부터 */
export function solvedRecords(problems: BaekjoonProblem[], solves: ExternalSolve[]): SolvedRecord[] {
  const own = new Set(problems.filter((p) => p.solvedOn).map((p) => p.number))
  const level = (r: SolvedRecord) => (r.solvedOn ? 0 : r.external?.level ?? 0)
  return [
    ...problems.flatMap((problem): SolvedRecord[] => (problem.solvedOn ? [{ key: String(problem.number), solvedOn: problem.solvedOn, problem }] : [])),
    ...solves.flatMap((external): SolvedRecord[] => (external.number !== null && own.has(external.number) ? [] : [{ key: `solved-${external.problemId}-${external.subId}`, solvedOn: external.solvedOn, external }])),
  ].sort((a, b) => (b.solvedOn ?? '').localeCompare(a.solvedOn ?? '') || level(b) - level(a) || a.key.localeCompare(b.key))
}

/** 기간 안의 풀이와 하루 목표를 채운 날. 하루 목표는 지난 값을 저장하지 않아 지금 목표로 센다. */
export function codingReport({ problems, attempts, solves, startedOn, goal, from, to, isRest }:
  SolveSource & { attempts: ProblemAttempt[]; goal: number; from: string; to: string; isRest: (date: string) => boolean }) {
  const inside = attempts.filter((a) => a.triedOn >= from && a.triedOn <= to)
  const solved = solvedByDate({ problems, attempts, solves, startedOn }, from, to)
  let days = 0
  let met = 0
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const count = solved.get(date)?.size ?? 0
    if (isRest(date) && !count) continue
    days++
    if (goal > 0 && count >= goal) met++
  }
  return {
    solved: new Set([...solved.values()].flatMap((numbers) => [...numbers])).size,
    results: (Object.keys(RESULTS) as ProblemResult[]).map((result) => ({ result, count: inside.filter((a) => a.result === result).length })),
    types: typeRecords(problems, inside), days, met,
  }
}
