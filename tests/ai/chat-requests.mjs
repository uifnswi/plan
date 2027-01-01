// 실제 Workers AI가 대화 요청을 알맞은 작업으로 바꾸는지 본다. 예시 데이터만 보내고 운영 데이터와 데이터베이스는 쓰지 않는다.
// CLOUDFLARE_ACCOUNT_ID와 CLOUDFLARE_AI_TOKEN을 환경변수로 넣고 실행한다. 무료 사용량을 쓰며, 시작할 때 최대 사용량을 먼저 보여 준다.
import { answerOf, buildChatBrief, CHAT_PROMPT, readReply } from '../../supabase/functions/study-plan/chat.ts'
import { askWorkersAi, DEFAULT_MODEL, mostNeurons } from '../../supabase/functions/study-plan/workersAi.ts'
import { chatSample, ids } from './sample.mjs'

const today = '2027-01-07' // 목요일
const has = (r, op, want = {}) => r.ops.some((x) => x.op === op && Object.entries(want).every(([k, v]) => x[k] === v))
const once = (r) => !r.ops.some((x) => x.op === 'goal')
const cases = [
  ['내일은 약속 있어서 1시간밖에 공부 못 해.', (r) => has(r, 'limit', { from: '2027-01-08', to: '2027-01-08', minutes: 60 }) && once(r)],
  ['이번 주말은 쉴래.', (r) => has(r, 'rest', { from: '2027-01-09', to: '2027-01-10' }) && once(r)],
  ['한능검 비중을 늘려 줘.', (r) => r.ops.some((x) => x.op === 'weight' && x.subjectId === ids.history && x.percent > 0)],
  ['토익 RC가 부족해서 문법 위주로 공부하고 싶어.', (r) => r.ops.some((x) => x.op === 'weight' && x.subjectId === ids.toeic && /문법/.test(x.topic ?? '')) || r.ops.some((x) => x.op === 'goal' && x.subjectId === ids.toeic && x.field === 'note')],
  ['한능검 시험이 2주 미뤄졌어.', (r) => has(r, 'goal', { subjectId: ids.history, field: 'examDate', value: '2027-02-27' })],
  ['컴활 시험이 2주 미뤄졌어.', (r) => Boolean(r.question) && !r.ops.length, '시험일이 없으니 되물어야 한다'],
  ['밀린 공부를 다음 주까지 다시 배치해 줘.', (r) => r.ops.some((x) => x.op === 'overdue' && x.to >= '2027-01-15' && x.to <= '2027-01-17')],
  ['지금 공부 속도로 목표를 달성할 수 있을까?', (r) => r.check && !r.ops.length],
  ['좀 줄여 줘.', (r) => Boolean(r.question) && !r.ops.length, '무엇을 줄일지 되물어야 한다'],
  ['아니, 2시간은 할 수 있어.', (r) => has(r, 'limit', { from: '2027-01-08', minutes: 120 }), '앞선 대화를 이어야 한다', [{ role: 'user', text: '내일은 1시간밖에 못 해' }, { role: 'assistant', text: '1월 8일 1시간까지만 공부. 일정 1개를 옮겨요.', label: '1월 8일 1시간까지만 공부', status: 'pending' }]],
]

const account = process.env.CLOUDFLARE_ACCOUNT_ID
const token = process.env.CLOUDFLARE_AI_TOKEN
const data = chatSample()
const brief = (text, history = []) => buildChatBrief(data, today, text, history, [])
console.log(`${DEFAULT_MODEL}, 요청 ${cases.length}개, 많아야 ${cases.reduce((n, [text,,, history]) => n + mostNeurons(DEFAULT_MODEL, brief(text, history).text, CHAT_PROMPT), 0)} Neurons`)
if (!account || !token) { console.log('CLOUDFLARE_ACCOUNT_ID와 CLOUDFLARE_AI_TOKEN이 없어 부르지 않았어요.'); process.exit(1) }
let used = 0
let passed = 0
for (const [text, right, why, history] of cases) {
  const started = Date.now()
  try {
    const b = brief(text, history)
    const reply = await askWorkersAi({ account, token, model: DEFAULT_MODEL, brief: b.text, prompt: CHAT_PROMPT })
    used += reply.neurons ?? 0
    const understood = readReply(reply.content, b, data, today)
    const good = Boolean(understood && right(understood))
    passed += good
    const answer = understood && answerOf(data, today, understood)
    console.log(`\n${good ? 'ok  ' : 'FAIL'} ${text}${why ? ` (${why})` : ''}\n     ${((Date.now() - started) / 1000).toFixed(1)}초, ${reply.neurons} Neurons\n     작업 ${understood ? JSON.stringify(understood.ops) : `읽을 수 없음: ${String(reply.content).slice(0, 300)}`}\n     답 ${answer === 'rejected' ? '검사에서 거절됨' : answer?.text ?? '없음'}`)
  } catch (error) {
    console.log(`\nFAIL ${text}\n     ${error.reason ?? error.message}`)
    if (['limit', 'key_invalid'].includes(error.reason)) break
  }
}
console.log(`\n${passed}/${cases.length}개 맞음, ${used} Neurons`)
