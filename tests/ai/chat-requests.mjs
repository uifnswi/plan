// 실제 Workers AI가 대화 요청을 알맞은 작업으로 바꾸는지 본다. 예시 데이터만 보내고 운영 데이터와 데이터베이스는 쓰지 않는다.
// CLOUDFLARE_ACCOUNT_ID와 CLOUDFLARE_AI_TOKEN을 환경변수로 넣고 실행한다. 무료 사용량을 쓰며, 시작할 때 최대 사용량을 먼저 보여 준다.
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { answerOf, buildChatBrief, CHAT_PROMPT, isCancel, readReply } from '../../supabase/functions/study-plan/chat.ts'
import { askWorkersAi, DEFAULT_MODEL, mostNeurons } from '../../supabase/functions/study-plan/workersAi.ts'
import { cases as all, today } from './chat-cases.mjs'
import { chatSample } from './sample.mjs'

const cases = all
  // 번호를 쓰면 그것만, 뒤에 횟수를 쓰면 그만큼 되풀이한다. 예: node … chat-requests.mjs 6,15 3
  .filter((c) => (process.argv[2] && process.argv[2] !== 'all' ? process.argv[2].split(',').includes(String(c.n)) : c.n <= 20))
  .flatMap((c) => Array.from({ length: Math.min(10, Math.max(1, Number(process.argv[3]) || 1)) }, (_, i) => ({ ...c, next: c.then?.texts[i % c.then.texts.length] })))

const account = process.env.CLOUDFLARE_ACCOUNT_ID
const token = process.env.CLOUDFLARE_AI_TOKEN
const data = chatSample()
const free = (c) => isCancel(c.text, data, today)
for (const c of cases) c.brief = buildChatBrief(data, today, c.text, c.history, [])
const most = (text) => mostNeurons(DEFAULT_MODEL, text, CHAT_PROMPT)
// 이어서 하는 말은 앞의 답이 붙어 조금 길어진다.
console.log(`${DEFAULT_MODEL}, 요청 ${cases.length}개${cases.some((c) => c.next) ? '와 이어서 하는 말' : ''}, 많아야 ${cases.reduce((n, c) => n + (free(c) ? 0 : most(c.brief.text)) + (c.next ? most(c.brief.text + ' '.repeat(600)) : 0), 0)} Neurons`)
if (!account || !token) { console.log('CLOUDFLARE_ACCOUNT_ID와 CLOUDFLARE_AI_TOKEN이 없어 부르지 않았어요.'); process.exit(1) }

/** 한 번 묻고 서버가 읽은 작업과 답을 돌려준다. */
async function ask(c, text, brief, right) {
  const started = Date.now()
  const row = { text, good: false, neurons: 0 }
  try {
    let understood
    if (isCancel(text, data, today)) understood = { ops: [], cancel: true }
    else {
      const reply = await askWorkersAi({ account, token, model: DEFAULT_MODEL, brief: brief.text, prompt: CHAT_PROMPT })
      Object.assign(row, { neurons: reply.neurons, content: reply.content })
      understood = readReply(reply.content, brief, data, today)
    }
    const answer = !understood.cancel && answerOf(data, today, understood, brief.text)
    Object.assign(row, { understood, answer: answer === 'rejected' ? answer : answer?.text, notes: answer?.detail?.notes, good: Boolean(answer !== 'rejected' && right(understood)) })
  } catch (error) { row.error = error.reason ?? error.message }
  row.seconds = (Date.now() - started) / 1000
  // AI의 답만으로 맞았는지, 서버가 바로잡았는지 나눠 볼 수 있게 원문을 함께 보여 준다.
  console.log(`\n${row.good ? 'ok  ' : 'FAIL'} ${c.n}. ${text}${c.why ? ` (${c.why})` : ''}\n     ${row.seconds.toFixed(1)}초, ${row.neurons} Neurons${row.content === undefined ? '' : `\n     AI ${String(row.content).replace(/\s+/g, ' ').slice(0, 300)}`}\n     ${row.error ?? `작업 ${JSON.stringify(row.understood.ops)}\n     답 ${row.understood.cancel ? '마지막 변경을 보여 주고 취소하거나 되돌리기를 묻는다' : row.answer === 'rejected' ? '검사에서 거절됨' : row.answer}`}`)
  return row
}
const results = []
for (const c of cases) {
  const row = { n: c.n, ...await ask(c, c.text, c.brief, c.right) }
  results.push(row)
  // 방금 받은 답을 그대로 앞선 대화로 넣고 이어서 묻는다. 첫 답이 틀렸어도 묻는다.
  if (c.next && row.answer) {
    const history = [...c.history, { role: 'user', text: c.text, day: today }, { role: 'assistant', text: row.answer, day: today }]
    results.push({ n: c.n, follows: c.text, ...await ask({ n: `${c.n} 이어서` }, c.next, buildChatBrief(data, today, c.next, history, row.understood.remember ? [row.understood.remember] : []), c.then.right) })
  }
  if (results.some((r) => ['limit', 'key_invalid'].includes(r.error))) break
}
// 예시 데이터로 받은 답만 남긴다. 토큰과 계정 ID는 적지 않는다.
const file = join(await mkdtemp(join(tmpdir(), 'planner-chat-')), 'results.json')
await writeFile(file, JSON.stringify(results, null, 2))
const total = cases.length + cases.filter((c) => c.next).length
console.log(`\n${results.filter((r) => r.good).length}/${total}개 맞음(이어서 한 말 포함), 가장 오래 ${Math.max(0, ...results.map((r) => r.seconds)).toFixed(1)}초, ${results.reduce((n, r) => n + r.neurons, 0)} Neurons\n결과: ${file}`)
