/** Cloudflare Workers AI 호출. 무료로 쓸 수 있다고 확인한 모델만 부른다. */
import { ANSWER_SCHEMA, INSTRUCTIONS } from './plan.ts'

interface Model {
  /** 토큰 100만 개당 Neurons. https://developers.cloudflare.com/workers-ai/platform/pricing/ (2027-01-01 확인) */
  input: number
  output: number
  /** 생각하는 과정도 출력으로 세므로 줄인다. */
  options: Record<string, unknown>
}
/** Workers Paid가 필요한 모델(kimi-k2.6, glm-5.x, deepseek-v4 등)은 넣지 않는다. */
export const MODELS: Record<string, Model> = {
  '@cf/google/gemma-4-26b-a4b-it': { input: 9091, output: 27273, options: { chat_template_kwargs: { enable_thinking: false } } },
  '@cf/openai/gpt-oss-120b': { input: 31818, output: 68182, options: { reasoning_effort: 'low' } },
  '@cf/openai/gpt-oss-20b': { input: 18182, output: 27273, options: { reasoning_effort: 'low' } },
  '@cf/zai-org/glm-4.7-flash': { input: 5500, output: 36400, options: { chat_template_kwargs: { enable_thinking: false } } },
}
export const DEFAULT_MODEL = '@cf/google/gemma-4-26b-a4b-it'
export const MAX_OUTPUT = 8000
/** 시키는 말과 답의 모양. 전체 계획과 대화가 같은 호출을 쓴다. */
export interface Prompt { name: string; system: string; schema: object; maxOutput: number; strict: boolean; /** 이보다 오래 걸리면 멈춘다(ms). */ timeout: number }
export const PLAN_PROMPT: Prompt = { name: 'study_plan', system: INSTRUCTIONS, schema: ANSWER_SCHEMA, maxOutput: MAX_OUTPUT, strict: true, timeout: 120_000 }
/** 무료 한도는 하루 10,000 Neurons. 같은 계정의 다른 사용과 반올림을 생각해 그 전에 멈춘다. */
export const DAILY_NEURONS = 9000

export type AiReason = 'key_required' | 'key_invalid' | 'limit' | 'busy' | 'timeout' | 'unavailable'
export class AiError extends Error {
  reason: AiReason
  /** false이면 계산하지 않은 것이 확실해 잡아 둔 사용량을 돌려준다. */
  billed: boolean
  constructor(reason: AiReason, billed: boolean) { super(reason); this.reason = reason; this.billed = billed }
}

export const neurons = (model: string, tokens: { input: number; output: number }) => Math.ceil((tokens.input * MODELS[model]!.input + tokens.output * MODELS[model]!.output) / 1_000_000)
/** 부르기 전에 잡아 둘 최댓값. 한 글자를 한 토큰으로 센다. */
export const mostNeurons = (model: string, brief: string, prompt = PLAN_PROMPT) => neurons(model, { input: brief.length + prompt.system.length + 1000, output: prompt.maxOutput })

export interface Reply { content: unknown; input: number; output: number; neurons: number; finished: boolean }

export function requestBody(model: string, brief: string, prompt = PLAN_PROMPT) {
  return {
    model, messages: [{ role: 'system', content: prompt.system }, { role: 'user', content: brief }],
    response_format: { type: 'json_schema', json_schema: { name: prompt.name, strict: prompt.strict, schema: prompt.schema } },
    temperature: 0.3, max_tokens: prompt.maxOutput, stream: false, ...MODELS[model]!.options,
  }
}

/** https://developers.cloudflare.com/workers-ai/platform/errors/ */
export function errorOf(status: number, body: unknown): AiError {
  const text = JSON.stringify(body ?? '')
  const has = (code: number) => new RegExp(String.raw`\b${code}\b`).test(text)
  if (has(3036)) return new AiError('limit', false)
  if (has(3040) || status === 429) return new AiError('busy', false)
  if (status === 401 || status === 403) return new AiError('key_invalid', false)
  if (status === 408) return new AiError('timeout', true)
  return new AiError('unavailable', status >= 500)
}

export async function askWorkersAi({ account, token, model, brief, prompt = PLAN_PROMPT, send = fetch, timeout = prompt.timeout }: {
  account: string; token: string; model: string; brief: string; prompt?: Prompt; send?: typeof fetch; timeout?: number
}): Promise<Reply> {
  let response: Response
  let body: unknown
  try {
    response = await send(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/v1/chat/completions`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody(model, brief, prompt)),
    })
    body = await response.json().catch(() => null)
  } catch (error) {
    throw new AiError((error as Error).name === 'TimeoutError' ? 'timeout' : 'unavailable', true)
  }
  if (!response.ok) throw errorOf(response.status, body)
  const reply = body as { choices?: { message?: { content?: unknown }; finish_reason?: string }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } } | null
  const choice = reply?.choices?.[0]
  const [input, output] = [reply?.usage?.prompt_tokens, reply?.usage?.completion_tokens]
  // 사용량을 알려 주지 않으면 잡아 둔 최댓값을 그대로 쓴 것으로 본다.
  const known = Number.isInteger(input) && Number.isInteger(output)
  return {
    content: choice?.message?.content ?? null, finished: choice?.finish_reason !== 'length',
    input: input ?? 0, output: output ?? 0, neurons: known ? neurons(model, { input: input!, output: output! }) : mostNeurons(model, brief, prompt),
  }
}
