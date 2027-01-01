// 실제 Workers AI가 대화 요청을 알맞은 작업으로 바꾸는지 본다. 예시 데이터만 보내고 운영 데이터와 데이터베이스는 쓰지 않는다.
// CLOUDFLARE_ACCOUNT_ID와 CLOUDFLARE_AI_TOKEN을 환경변수로 넣고 실행한다. 무료 사용량을 쓰며, 시작할 때 최대 사용량을 먼저 보여 준다.
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { answerOf, buildChatBrief, CHAT_PROMPT, isCancel, readReply } from '../../supabase/functions/study-plan/chat.ts'
import { askWorkersAi, DEFAULT_MODEL, mostNeurons } from '../../supabase/functions/study-plan/workersAi.ts'
import { chatSample, ids } from './sample.mjs'

const today = '2027-01-07' // 목요일
const END = '2027-03-04'
const has = (r, op, want = {}) => r.ops.some((x) => x.op === op && Object.entries(want).every(([k, v]) => x[k] === v))
/** 정해진 작업만 있는가. 말하지 않은 것을 더했으면 틀린 것이다. */
const only = (r, ...ops) => r.ops.map((x) => x.op).sort().join() === ops.sort().join()
const asks = (r) => Boolean(r.question) && !r.ops.length
/** 앞에서 이렇게 말했고 변경안을 받은 대화 */
const earlier = (text, label, ops, status = 'pending') => [{ role: 'user', text, day: today }, { role: 'assistant', text: `${label}.`, label, status, ops, day: today }]
const limit = (from, to, minutes) => ({ op: 'limit', from, to, minutes })
const weekend = { op: 'rest', from: '2027-01-09', to: '2027-01-10' }
const othersUp = (r) => r.ops.length > 0 && r.ops.every((x) => x.op === 'weight' && x.percent > 0 && (x.others ? x.subjectId === ids.history : x.subjectId !== ids.history))
const cases = [
  ['내일은 약속 있어서 1시간밖에 공부 못 해.', (r) => only(r, 'limit') && has(r, 'limit', limit('2027-01-08', '2027-01-08', 60))],
  ['이번 주말은 쉴래.', (r) => only(r, 'rest') && has(r, 'rest', weekend)],
  ['한능검 비중을 늘려 줘.', (r) => only(r, 'weight') && has(r, 'weight', { subjectId: ids.history, percent: 30, assumed: true }), '기본값 30%이고 메모는 그대로여야 한다'],
  ['토익 RC가 부족해서 문법 위주로 공부하고 싶어.', (r) => r.ops.some((x) => x.op === 'weight' && x.subjectId === ids.toeic && x.percent > 0) || has(r, 'goal', { subjectId: ids.toeic, field: 'note' })],
  ['한능검 시험이 2주 미뤄졌어.', (r) => only(r, 'goal') && has(r, 'goal', { subjectId: ids.history, field: 'examDate', value: '2027-02-27' })],
  ['컴활 시험이 2주 미뤄졌어.', (r) => asks(r) && /컴활의 시험일이 아직/.test(r.question), '시험일이 없으니 새 시험일을 물어야 한다'],
  ['밀린 공부를 다음 주까지 다시 배치해 줘.', (r) => only(r, 'overdue') && has(r, 'overdue', { to: '2027-01-17' }), '다음 주 일요일까지'],
  ['지금 공부 속도로 목표를 달성할 수 있을까?', (r) => r.check && !r.ops.length],
  ['좀 줄여 줘.', asks, '무엇을 줄일지 되물어야 한다'],
  ['아니, 2시간은 할 수 있어.', (r) => only(r, 'limit') && has(r, 'limit', limit('2027-01-08', '2027-01-08', 120)), '앞에서 말한 날을 이어야 한다', earlier('내일은 1시간밖에 못 해', '1월 8일 1시간까지만 공부', [limit('2027-01-08', '2027-01-08', 60)])],
  ['내일부터 3일 동안 1시간만 공부할래.', (r) => only(r, 'limit') && has(r, 'limit', limit('2027-01-08', '2027-01-10', 60))],
  ['이번 주는 토익만 집중하고 싶어.', (r) => only(r, 'focus') && has(r, 'focus', { subjectId: ids.toeic, from: today, to: '2027-01-10' })],
  ['내일은 쉬고 모레부터 다시 공부할래.', (r) => only(r, 'rest') && has(r, 'rest', { from: '2027-01-08', to: '2027-01-08' })],
  ['다음 주 월요일부터 금요일까지 컴활을 집중적으로 공부할래.', (r) => only(r, 'weight') && has(r, 'weight', { subjectId: ids.computer, percent: 50, from: '2027-01-11', to: '2027-01-15' })],
  ['한능검 시험이 미뤄졌으니 다른 과목 비중을 늘려 줘.', othersUp, '한능검은 늘리지 않아야 한다'],
  ['밀린 공부를 무리하지 않게 다음 주까지 나눠 줘.', (r) => only(r, 'overdue') && has(r, 'overdue', { to: '2027-01-17', gentle: true })],
  ['아까 바꾼 계획 취소해 줘.', (r) => r.cancel && !r.ops.length, 'AI를 부르지 않는다', earlier('이번 주말은 쉴래', '1월 9일~10일 쉬기', [weekend])],
  ['아니다, 일요일은 2시간 공부할래.', (r) => has(r, 'rest', { from: '2027-01-09', to: '2027-01-09' }) && has(r, 'limit', limit('2027-01-10', '2027-01-10', 120)), '앞선 요청과 충돌하면 나중 말을 따르고 토요일은 그대로 쉰다', earlier('이번 주말은 쉴래', '1월 9일~10일 쉬기', [weekend])],
  ['토익 비중도 50% 늘려 줘.', (r) => only(r, 'rest', 'weight') && has(r, 'rest', weekend) && has(r, 'weight', { subjectId: ids.toeic, percent: 50, to: END }), '앞선 요청을 잃지 않아야 한다', earlier('이번 주말은 쉴래', '1월 9일~10일 쉬기', [weekend])],
  ['내일은 1시간만 하고 이번 주말은 쉬고, 밀린 공부는 다음 주까지 나눠 줘.', (r) => only(r, 'limit', 'rest', 'overdue') && has(r, 'limit', limit('2027-01-08', '2027-01-08', 60)) && has(r, 'rest', weekend) && has(r, 'overdue', { to: '2027-01-17' }), '복합 요청'],
  // 21번부터는 15번과 비슷한 말이다. 번호를 써야 시험한다.
  ['한능검 빼고 다른 과목을 늘려 줘.', othersUp],
  ['한능검은 그대로 두고 나머지 과목 시간을 늘려 줘.', othersUp],
  ['한능검 시험이 얼마 안 남았으니 다른 과목은 줄여 줘.', (r) => r.ops.length > 0 && r.ops.every((x) => x.op === 'weight' && x.percent < 0 && (x.others ? x.subjectId === ids.history : x.subjectId !== ids.history)), '한능검은 줄이지 않아야 한다'],
  ['한능검은 줄이고 나머지 과목은 늘려 줘.', (r) => only(r, 'weight', 'weight') && r.ops.some((x) => x.subjectId === ids.history && !x.others && x.percent < 0) && r.ops.some((x) => x.subjectId === ids.history && x.others && x.percent > 0)],
].map((c, i) => ({ n: i + 1, text: c[0], right: c[1], why: c[2], history: c[3] ?? [] }))
  // 번호를 쓰면 그것만, 뒤에 횟수를 쓰면 그만큼 되풀이한다. 예: node … chat-requests.mjs 6,15 3
  .filter((c) => (process.argv[2] && process.argv[2] !== 'all' ? process.argv[2].split(',').includes(String(c.n)) : c.n <= 20))
  .flatMap((c) => Array.from({ length: Math.min(10, Math.max(1, Number(process.argv[3]) || 1)) }, () => ({ ...c })))

const account = process.env.CLOUDFLARE_ACCOUNT_ID
const token = process.env.CLOUDFLARE_AI_TOKEN
const data = chatSample()
const free = (c) => isCancel(c.text, data, today)
for (const c of cases) c.brief = buildChatBrief(data, today, c.text, c.history, [])
console.log(`${DEFAULT_MODEL}, 요청 ${cases.length}개, 많아야 ${cases.reduce((n, c) => n + (free(c) ? 0 : mostNeurons(DEFAULT_MODEL, c.brief.text, CHAT_PROMPT)), 0)} Neurons`)
if (!account || !token) { console.log('CLOUDFLARE_ACCOUNT_ID와 CLOUDFLARE_AI_TOKEN이 없어 부르지 않았어요.'); process.exit(1) }
const results = []
for (const c of cases) {
  const started = Date.now()
  const row = { n: c.n, text: c.text, good: false, neurons: 0 }
  results.push(row)
  try {
    let understood
    if (free(c)) understood = { ops: [], cancel: true }
    else {
      const reply = await askWorkersAi({ account, token, model: DEFAULT_MODEL, brief: c.brief.text, prompt: CHAT_PROMPT })
      Object.assign(row, { neurons: reply.neurons, content: reply.content })
      understood = readReply(reply.content, c.brief, data, today)
    }
    const answer = understood && !understood.cancel && answerOf(data, today, understood, c.brief.text)
    // AI의 답만으로 맞았는지, 서버가 바로잡았는지 나눠 볼 수 있게 원문을 함께 보여 준다.
    Object.assign(row, { seconds: (Date.now() - started) / 1000, understood, answer: answer === 'rejected' ? answer : answer?.text, notes: answer?.detail?.notes, good: Boolean(understood && answer !== 'rejected' && c.right(understood)) })
    console.log(`\n${row.good ? 'ok  ' : 'FAIL'} ${c.n}. ${c.text}${c.why ? ` (${c.why})` : ''}\n     ${row.seconds.toFixed(1)}초, ${row.neurons} Neurons${row.content === undefined ? '' : `\n     AI ${String(row.content).replace(/\s+/g, ' ').slice(0, 300)}`}\n     작업 ${understood ? JSON.stringify(understood.ops) : `읽을 수 없음: ${String(row.content).slice(0, 300)}`}\n     답 ${understood?.cancel ? '마지막 변경을 보여 주고 취소하거나 되돌리기를 묻는다' : answer === 'rejected' ? '검사에서 거절됨' : answer?.text ?? '없음'}`)
  } catch (error) {
    row.error = error.reason ?? error.message
    console.log(`\nFAIL ${c.n}. ${c.text}\n     ${row.error}`)
    if (['limit', 'key_invalid'].includes(error.reason)) break
  }
}
// 예시 데이터로 받은 답만 남긴다. 토큰과 계정 ID는 적지 않는다.
const file = join(await mkdtemp(join(tmpdir(), 'planner-chat-')), 'results.json')
await writeFile(file, JSON.stringify(results, null, 2))
console.log(`\n${results.filter((r) => r.good).length}/${cases.length}개 맞음, 가장 오래 ${Math.max(0, ...results.map((r) => r.seconds ?? 0)).toFixed(1)}초, ${results.reduce((n, r) => n + r.neurons, 0)} Neurons\n결과: ${file}`)
