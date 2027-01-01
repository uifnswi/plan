/**
 * 무료 모델의 실제 사용량과 계획 품질을 예시 데이터로 견준다. 실제 Workers AI를 부르므로 npm test에는 들어 있지 않다.
 *   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_AI_TOKEN=... node --experimental-strip-types tests/ai/compare-models.mjs [모델 이름의 일부] [반복 횟수]
 * 답의 원문은 TEMP 폴더에 저장해 한국어를 직접 읽어 본다.
 */
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildBrief, checkPlan, readAnswer, schedule } from '../../supabase/functions/study-plan/plan.ts'
import { askWorkersAi, MODELS, mostNeurons } from '../../supabase/functions/study-plan/workersAi.ts'
import { options, quality, sample } from './sample.mjs'

const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_AI_TOKEN: token } = process.env
if (!account || !token) { console.error('CLOUDFLARE_ACCOUNT_ID와 CLOUDFLARE_AI_TOKEN이 필요해요.'); process.exit(1) }
const models = Object.keys(MODELS).filter((name) => name.includes(process.argv[2] ?? ''))
const times = Number(process.argv[3] ?? 1)
const data = sample()
const brief = buildBrief(data, options)
const most = models.reduce((sum, model) => sum + mostNeurons(model, brief.text) * times, 0)
if (most > 5000) { console.error(`많으면 ${most} Neurons를 써요. 반복 횟수를 줄여 주세요.`); process.exit(1) }
const folder = await mkdtemp(join(tmpdir(), 'planner-ai-'))
for (const model of models) for (let n = 1; n <= times; n++) {
  const started = Date.now()
  try {
    const reply = await askWorkersAi({ account, token, model, brief: brief.text })
    const seconds = Math.round((Date.now() - started) / 1000)
    await writeFile(join(folder, `${model.split('/').at(-1)}-${n}.json`), typeof reply.content === 'string' ? reply.content : JSON.stringify(reply.content, null, 2))
    const usage = { model, seconds, input: reply.input, output: reply.output, neurons: reply.neurons }
    const answer = reply.finished ? readAnswer(reply.content, brief) : null
    if (!answer) { console.log({ ...usage, result: reply.finished ? 'JSON을 읽을 수 없음' : '출력 한도에서 잘림' }); continue }
    const plan = schedule(data, options, brief, answer)
    console.dir({ ...usage, rejected: checkPlan(data, options, plan.entries), ...quality(data, plan), summary: answer.summary, reasons: answer.reasons.map((r) => r.text) }, { depth: 4 })
  } catch (error) { console.log({ model, seconds: Math.round((Date.now() - started) / 1000), failed: error.reason ?? error.message }) }
}
console.log('답의 원문:', folder)
