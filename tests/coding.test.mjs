import assert from 'node:assert/strict'
import test from 'node:test'
import { TYPES, choosePicks, codingReport, estimateLevel, findSlots, levelName, levelRange, parseLevel, pickProblem, planProblems, problemName, solvedByDate, solvedRecords, tierName, typeNames, typeRecords, weakTypes, weekKinds } from '../src/data/coding.ts'

const settings = (rest = {}) => ({ subjectId: 's', language: 'Python', currentLevel: 8, useTier: true, targetLevel: 14, mode: 'auto', tags: [], minutes: 40, startTime: '19:00', levelSetAt: '2027-01-01T00:00:00Z', ...rest })
const problem = (number, tags, level = 8, rest = {}) => ({ number, title: `p${number}`, difficulty: levelName(level), category: '', url: '', solvedOn: null, level, tags, kind: null, assignedFor: null, taskId: null, ...rest })
let sequence = 0
const attempt = (number, result, triedOn = '2027-01-05') => ({ id: String(++sequence), number, result, triedOn, createdAt: `${triedOn}T10:00:${String(sequence % 60).padStart(2, '0')}Z` })
// 2027-01-04는 월요일
const source = (rest = {}) => ({
  project: { startDate: '2027-01-01', endDate: '2027-01-31', availableMinutes: null }, settings: { restWeekdays: [], restDates: [] },
  subjects: [{ id: 's', examDate: null, archivedAt: null }], tasks: [], fixedEvents: [], ...rest,
})
const ask = (rest = {}) => ({ subjectId: 's', from: '2027-01-04', days: 1, perDay: 1, startTime: '19:00', minutes: 40, assigned: new Map(), ...rest })

test('levels are read from what people already wrote', () => {
  assert.deepEqual([1, 5, 6, 8, 15, 30].map(levelName), ['브론즈 V', '브론즈 I', '실버 V', '실버 III', '골드 I', '루비 I'])
  for (let level = 1; level <= 30; level++) assert.equal(parseLevel(levelName(level)), level)
  assert.deepEqual(['백준 실버 3', 'Silver III', '골드4', 'gold IV', '플래 2', '입문', '495점', '실버'].map(parseLevel), [8, 8, 12, 12, 19, null, null, null])
  assert.equal(new Set(TYPES.map((t) => t.key)).size, TYPES.length)
  assert.equal(typeNames(['dp', 'bfs', 'geometry']), '동적 계획법, 너비 우선 탐색 외 1개')
})

test('a week of problems follows 20:60:20 and counts what was already assigned', () => {
  const none = { review: 0, fit: 0, stretch: 0 }
  const count = (kinds) => ['review', 'fit', 'stretch'].map((k) => kinds.filter((x) => x === k).length)
  assert.deepEqual(count(weekKinds(none, 5)), [1, 3, 1])
  assert.deepEqual(count(weekKinds(none, 20)), [4, 12, 4])
  for (let n = 1; n < 5; n++) {
    const first = weekKinds(none, n)
    const [review, fit, stretch] = count(first)
    assert.deepEqual(count([...first, ...weekKinds({ review, fit, stretch }, 5 - n)]), [1, 3, 1], 'asking day by day gives the same week')
  }
  const slots = ['2027-01-09', '2027-01-10', '2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15'].map((date) => ({ date, startTime: '19:00' }))
  const before = [1, 2, 3].map((n) => problem(n, ['dp'], 8, { kind: 'fit', assignedFor: '2027-01-05' }))
  const plans = planProblems({ settings: settings(), problems: before, attempts: [], slots })
  assert.deepEqual(count(plans.slice(0, 2).map((p) => p.kind)), [1, 0, 1], 'the rest of this week fills the gap')
  assert.deepEqual(count(plans.slice(2).map((p) => p.kind)), [1, 3, 1], 'a new week starts on Monday')
})

test('difficulty stays near the level, under the goal, and inside the scale', () => {
  assert.deepEqual(['review', 'fit', 'stretch'].map((k) => levelRange(k, 8, 14)), [{ low: 4, high: 6 }, { low: 7, high: 9 }, { low: 10, high: 12 }])
  assert.deepEqual(['review', 'fit', 'stretch'].map((k) => levelRange(k, 20, 10)), [{ low: 6, high: 8 }, { low: 9, high: 10 }, { low: 12, high: 12 }])
  for (const kind of ['review', 'fit', 'stretch']) for (let level = 1; level <= 30; level++) for (let target = 1; target <= 30; target++) {
    const { low, high } = levelRange(kind, level, target)
    assert.ok(low >= 1 && low <= high && high <= 30)
  }
})

test('results move the level, and results before the level was set do not', () => {
  const problems = [problem(1, ['dp']), problem(2, ['dp'], 3)]
  const level = (list, rest) => estimateLevel(settings(rest), problems, list)
  assert.equal(level([]), 8)
  assert.equal(level([], { currentLevel: null }), 4)
  assert.ok(level([attempt(1, 'alone'), attempt(1, 'alone')]) > 8.9)
  assert.ok(level([attempt(1, 'failed')]) < 8)
  assert.ok(level([attempt(2, 'failed')]) < level([attempt(1, 'failed')]), 'failing an easy problem lowers it more')
  assert.equal(level([attempt(1, 'failed', '2026-12-30')]), 8)
  assert.equal(level([attempt(99, 'alone')]), 8, 'a deleted problem is ignored')
})

test('success counts solving alone or with a hint, and weak types need evidence', () => {
  const problems = [problem(1, ['dp', 'math']), problem(2, ['bfs']), problem(3, [], 8, { category: '이분 탐색' })]
  const attempts = [attempt(1, 'failed'), attempt(1, 'solution'), attempt(1, 'hint'), attempt(2, 'failed'), attempt(3, 'alone')]
  const records = typeRecords(problems, attempts)
  assert.deepEqual(records.map((r) => [r.key, r.tried, r.succeeded]), [['math', 3, 1], ['dp', 3, 1], ['binary_search', 1, 1], ['bfs', 1, 0]])
  assert.deepEqual(weakTypes(records).map((r) => r.key).sort(), ['dp', 'math'], 'one failure is not enough')
})

test('the study mode decides the types', () => {
  const slots = Array.from({ length: 5 }, (_, i) => ({ date: `2027-01-0${i + 4}`, startTime: '19:00' }))
  const problems = [problem(1, ['dp']), problem(2, ['stack'])]
  const attempts = [attempt(1, 'failed'), attempt(1, 'failed'), attempt(1, 'solution'), attempt(2, 'alone'), attempt(2, 'alone')]
  const tags = (rest, list = attempts) => new Set(planProblems({ settings: settings(rest), problems, attempts: list, slots }).map((p) => p.query.tag))
  assert.deepEqual([...tags({ mode: 'pick', tags: ['bfs', 'sorting'] })].sort(), ['bfs', 'sorting'])
  assert.deepEqual([...tags({ mode: 'weak' })], ['dp'])
  assert.ok(tags({ mode: 'weak' }, []).size > 1, 'without records it falls back to automatic')
  assert.ok(tags({}).size > 2)
  const beginner = planProblems({ settings: settings({ currentLevel: null, targetLevel: 8 }), problems: [], attempts: [], slots })
  for (const p of beginner) assert.ok(TYPES.find((t) => t.key === p.query.tag).from <= p.query.high, 'beginners do not get advanced types')
  const fit = planProblems({ settings: settings({ mode: 'weak' }), problems, attempts, slots }).find((p) => p.kind === 'fit')
  assert.ok(fit.query.high <= Math.round(estimateLevel(settings(), problems, attempts)), 'a weak type starts a step easier')
  const many = planProblems({ settings: settings(), problems: [], attempts: [], slots: Array.from({ length: 20 }, (_, i) => ({ date: `2027-01-${String(i + 4).padStart(2, '0')}`, startTime: '19:00' })) })
  assert.ok(new Set(many.map((p) => JSON.stringify(p.query))).size <= 12, 'one request is enough')
})

test('solved, assigned and repeated problems are never recommended', () => {
  const slots = Array.from({ length: 5 }, (_, i) => ({ date: `2027-01-0${i + 4}`, startTime: '19:00' }))
  const plans = planProblems({ settings: settings(), problems: [], attempts: [], slots })
  const pools = plans.map(({ query }) => ({ ...query, stale: false, savedAt: null, problems: [1, 2, 3, 4, 5, 6].map((n) => ({ number: query.low * 100 + n, title: '', level: query.low, tags: [query.tag] })) }))
  const known = pools.map((p) => p.problems[0].number)
  const picks = choosePicks(plans, pools, known, () => 0)
  assert.equal(picks.length, 5)
  assert.equal(new Set(picks.map((p) => p.problem.number)).size, 5)
  assert.ok(picks.every((p) => !known.includes(p.problem.number) && p.problem.level >= p.query.low && p.problem.level <= p.query.high))
  const other = pickProblem(picks[0], pools, new Set([...known, ...picks.map((p) => p.problem.number)]), () => 0)
  assert.ok(other && other.number !== picks[0].problem.number, 'a replacement is a different problem')
  assert.deepEqual(choosePicks(plans, [], known), [])
})

test('slots avoid rest days, other schedules, limits and the exam', () => {
  const at = (date, startTime, plannedMinutes, rest = {}) => ({ id: date + startTime, subjectId: 's', date, startTime, plannedMinutes, done: false, ...rest })
  const list = (src, rest) => findSlots(source(src), ask(rest)).slots.map((s) => `${s.date.slice(8)} ${s.startTime}`)
  assert.deepEqual(list({}, { perDay: 2, days: 2 }), ['04 19:00', '04 19:40', '05 19:00', '05 19:40'])
  assert.deepEqual(list({ settings: { restWeekdays: [1], restDates: ['2027-01-05'] } }, { days: 2 }), ['06 19:00', '07 19:00'])
  assert.deepEqual(list({ tasks: [at('2027-01-04', '18:30', 60)], fixedEvents: [{ date: '2027-01-04', startTime: '20:00', endTime: '21:00' }] }), ['04 21:00'])
  assert.deepEqual(list({}, { perDay: 2, assigned: new Map([['2027-01-04', 1]]) }), ['04 19:00'], 'assigned problems count toward the day')
  assert.deepEqual(list({ subjects: [{ id: 's', examDate: '2027-01-05', archivedAt: null }] }, { days: 7 }), ['04 19:00', '05 19:00'])
  assert.deepEqual(findSlots(source({ project: { startDate: '2027-01-01', endDate: '2027-01-31', availableMinutes: Array(7).fill(60) } }), ask({ perDay: 3 })), { slots: [{ date: '2027-01-04', startTime: '19:00' }], missing: 2 })
  assert.equal(findSlots(source(), ask({ startTime: '23:30' })).missing, 1, 'nothing runs past midnight')
  assert.deepEqual(list({ subjects: [{ id: 's', examDate: null, archivedAt: null }, { id: 'old', examDate: null, archivedAt: 'x' }], tasks: [at('2027-01-04', '19:00', 60, { subjectId: 'old' })] }), ['04 19:00'])
})

test('the report counts solved problems and days that met the goal', () => {
  const problems = [problem(1, ['dp']), problem(2, ['bfs']), problem(3, [], 8, { solvedOn: '2027-01-06' })]
  const attempts = [attempt(1, 'alone', '2027-01-04'), attempt(2, 'failed', '2027-01-05'), attempt(2, 'hint', '2027-01-20')]
  const report = codingReport({ problems, attempts, goal: 1, from: '2027-01-04', to: '2027-01-10', isRest: (d) => d >= '2027-01-09' })
  assert.deepEqual([report.solved, report.days, report.met], [2, 5, 2])
  assert.deepEqual(report.results.map((r) => r.count), [1, 0, 0, 1])
})

test('the solved.ac tier sets the level until the user turns it off', () => {
  const solved = { tier: 13, tierAt: '2027-01-04T00:00:00Z', tagSolved: { dp: 5 } }
  const problems = [problem(1, ['bfs'], 13)]
  const level = (rest, list = [], account = solved) => estimateLevel(settings(rest), problems, list, account)
  assert.equal(level(), 13)
  assert.deepEqual([level({ useTier: false }), level({}, [], null), level({}, [], { ...solved, tier: 0 }), level({}, [], { ...solved, tier: null }), level({}, [], { ...solved, tier: 31 })], [8, 8, 8, 8, 30])
  assert.ok(level({}, [attempt(1, 'failed')]) < 13)
  assert.equal(level({}, [attempt(1, 'failed', '2027-01-03')]), 13, 'results before the tier changed are already in it')
  assert.deepEqual([0, null, 1, 30, 31].map(tierName), ['티어 없음', '티어 없음', '브론즈 V', '루비 I', '마스터'])
  const slots = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08'].map((date) => ({ date, startTime: '19:00' }))
  const plans = planProblems({ settings: settings({ targetLevel: 20 }), problems: [], attempts: [], slots, solved })
  assert.deepEqual(plans.find((p) => p.kind === 'fit').query, { ...plans.find((p) => p.kind === 'fit').query, low: 12, high: 14 })
  assert.equal(plans.find((p) => p.kind === 'review').query.tag, 'dp', 'reviews come from types solved on solved.ac')
})

test('outside solves count for today once and never change days before connecting', () => {
  const solve = (number, solvedOn, rest = {}) => ({ problemId: number, subId: '', number, title: `s${number}`, label: null, link: null, level: 5, solvedOn, ...rest })
  const problems = [problem(1, [], 8, { solvedOn: '2027-01-05' }), problem(2, [], 8, { solvedOn: '2027-01-05', solvedSynced: true }), problem(3, [], 8, { solvedOn: '2026-12-01', solvedSynced: true }), problem(4, [])]
  const solves = [solve(1, '2027-01-05'), solve(2, '2027-01-05'), solve(3, '2026-12-01'), solve(50, '2027-01-05'), solve(51, '2026-12-01'), solve(null, '2027-01-05', { problemId: 9, subId: 'a', label: 'x 9 a' })]
  const count = (startedOn) => { const days = solvedByDate({ problems, solves, startedOn }, '2026-12-01', '2027-01-05'); return [days.get('2026-12-01')?.size ?? 0, days.get('2027-01-05')?.size ?? 0] }
  assert.deepEqual(count('2027-01-05'), [0, 4])
  assert.deepEqual(count(null), [0, 1])
  assert.deepEqual(count('2026-11-01'), [2, 4])
  const report = (rest) => codingReport({ problems, attempts: [], goal: 2, from: '2026-12-01', to: '2027-01-05', isRest: () => false, ...rest })
  assert.deepEqual([report({ solves, startedOn: '2027-01-05' }).met, report({}).met], [1, 0])
  // 직접 적은 날짜가 있으면 solved.ac의 다른 날짜로 한 번 더 세지 않는다.
  assert.equal(solvedByDate({ problems: [problems[0]], solves: [solve(1, '2027-01-04')], startedOn: '2027-01-01' }, '2027-01-01', '2027-01-31').size, 1)
  assert.deepEqual(solvedRecords(problems, solves).map((r) => r.key), ['1', '2', 'solved-50-', 'solved-9-a', '3', 'solved-51-'])
  const undated = [{ ...solve(60, null), level: 2 }, { ...solve(61, null), level: 9 }]
  assert.deepEqual(solvedRecords(problems, [...undated, ...solves]).slice(-2).map((r) => r.key), ['solved-61-', 'solved-60-'], 'undated solves come last, hardest first')
  assert.deepEqual(solvedByDate({ problems, solves: undated, startedOn: '2026-01-01' }, '2026-01-01', '2027-12-31'), solvedByDate({ problems, startedOn: '2026-01-01' }, '2026-01-01', '2027-12-31'), 'and never count for a day')
  assert.deepEqual([problemName({ number: 1000 }), problemName({ number: 1_000_000_001, label: '정올 1' })], ['1000번', '정올 1'])
})
