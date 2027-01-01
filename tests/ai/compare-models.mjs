/**
 * 무료 모델의 실제 사용량과 계획 품질을 예시 데이터로 견준다. 실제 Workers AI를 부르므로 npm test에는 들어 있지 않다.
 *   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_AI_TOKEN=... node --experimental-strip-types tests/ai/compare-models.mjs [모델 이름의 일부, 쉼표로 여러 개] [반복 횟수]
 * 저장한 답을 지금 코드로 다시 배치한다. 모델을 부르지 않아 토큰과 사용량이 들지 않는다.
 *   node --experimental-strip-types tests/ai/compare-models.mjs --replay <폴더>
 * 답의 원문과 results.json은 TEMP 폴더에 저장한다. 토큰과 계정 ID는 저장하지 않는다.
 */
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildBrief, checkPlan, readAnswer, schedule } from '../../supabase/functions/study-plan/plan.ts'
import { askWorkersAi, MODELS, mostNeurons } from '../../supabase/functions/study-plan/workersAi.ts'
import { judgement, options, quality, sample } from './sample.mjs'

const data = sample()
const brief = buildBrief(data, options)
function measure(content) {
  const answer = readAnswer(content, brief)
  if (!answer) return { result: '쓸 수 있는 답이 없음' }
  const plan = schedule(data, options, brief, answer)
  return { rejected: checkPlan(data, options, plan.entries), ...quality(data, plan), ...judgement(data, brief, answer), summary: answer.summary, reasons: answer.reasons.map((r) => r.text) }
}

if (process.argv[2] === '--replay') {
  const folder = process.argv[3]
  for (const name of (await readdir(folder)).filter((f) => f.endsWith('.json') && f !== 'results.json')) console.dir({ name, ...measure(await readFile(join(folder, name), 'utf8')) }, { depth: 4 })
  process.exit(0)
}

const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_AI_TOKEN: token } = process.env
if (!account || !token) { console.error('CLOUDFLARE_ACCOUNT_ID와 CLOUDFLARE_AI_TOKEN이 필요해요.'); process.exit(1) }
const parts = (process.argv[2] ?? '').split(',')
const models = Object.keys(MODELS).filter((name) => parts.some((part) => name.includes(part)))
const times = Number(process.argv[3] ?? 1)
const most = models.reduce((sum, model) => sum + mostNeurons(model, brief.text) * times, 0)
if (!models.length || !Number.isInteger(times) || times < 1) { console.error('모델 이름이나 반복 횟수를 확인해 주세요.'); process.exit(1) }
if (most > 5000) { console.error(`많으면 ${most} Neurons를 써요. 반복 횟수를 줄여 주세요.`); process.exit(1) }
const folder = await mkdtemp(join(tmpdir(), 'planner-ai-'))
const results = []
// 모델을 번갈아 불러 시간대에 따른 혼잡이 한 모델에만 몰리지 않게 한다.
for (let n = 1; n <= times; n++) for (const model of models) {
  const started = Date.now()
  let result
  try {
    const reply = await askWorkersAi({ account, token, model, brief: brief.text })
    const seconds = Math.round((Date.now() - started) / 1000)
    await writeFile(join(folder, `${model.split('/').at(-1)}-${n}.json`), typeof reply.content === 'string' ? reply.content : JSON.stringify(reply.content, null, 2))
    result = { model, n, seconds, input: reply.input, output: reply.output, neurons: reply.neurons, ...(reply.finished ? measure(reply.content) : { result: '출력 한도에서 잘림' }) }
  } catch (error) { result = { model, n, seconds: Math.round((Date.now() - started) / 1000), failed: error.reason ?? error.message } }
  results.push(result)
  await writeFile(join(folder, 'results.json'), JSON.stringify(results, null, 2))
  console.dir(result, { depth: 4 })
}
console.table(results.map((r) => ({ 모델: r.model.split('/').at(-1), 회: r.n, 초: r.seconds, Neurons: r.neurons, 결과: r.failed ?? r.result ?? r.rejected ?? '통과', 미배정: r.leftovers?.length, '빈도 미달': r.lowFrequencyWeeks, '버린 줄': r.droppedLines, '시험 전 빈 구간': r.emptyBeforeExam?.length })))
console.log('결과와 답의 원문:', folder)
