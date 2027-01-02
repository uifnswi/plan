import type { AiPlanReason } from '@/data/types'

/** 대화와 전체 계획이 함께 쓰는 안내 */
export const aiReasons: Record<AiPlanReason, string> = {
  no_server: '예시 모드에서는 AI를 부르지 않아요. 계정으로 로그인하는 실제 서비스에서 쓸 수 있어요.',
  key_required: 'AI가 아직 연결되지 않았어요. 고급 옵션의 ChatGPT에서 만들어 가져오기를 써 주세요.',
  key_invalid: 'AI 연결 설정이 올바르지 않아요. 운영자가 Cloudflare 토큰을 확인해야 해요.',
  limit: '오늘 쓸 수 있는 무료 AI 사용량을 다 썼어요. 유료로 넘어가지 않고, 한국 시간 오전 9시에 다시 쓸 수 있어요. 일정은 그대로예요.',
  running: '앞선 요청에 아직 답하고 있어요. 잠시 뒤에 다시 눌러 주세요.',
  busy: 'AI를 쓰는 사람이 많아 지금은 답을 받지 못했어요. 일정은 그대로예요. 잠시 뒤에 다시 시도해 주세요.',
  timeout: 'AI의 답이 너무 오래 걸려 멈췄어요. 일정은 그대로예요. 잠시 뒤에 다시 시도해 주세요.',
  unavailable: 'AI 매니저에 연결하지 못했어요. 일정은 그대로예요. 인터넷 연결을 확인하고 다시 시도해 주세요.',
  nothing: '계획할 과목이 없어요. 과목을 추가하거나 시험일을 확인해 주세요.',
  no_room: '비어 있는 공부 시간이 없어요. 하루 공부 시간 한도나 시작 시각을 바꿔 주세요.',
  bad_answer: 'AI의 답이 규칙에 맞지 않아 쓰지 않았어요. 일정은 그대로예요. 다시 시도해 주세요.',
  changed: '미리 본 뒤에 일정이나 진도가 바뀌어 저장하지 않았어요. 기존 일정은 그대로예요. 계획을 다시 만들어 주세요.',
  outdated: '날짜가 지났거나 대상이 없어져 다시 계산할 수 없어요. 새로 요청해 주세요.',
}
export const unusableReasons: (AiPlanReason | null)[] = ['no_server', 'key_required']
