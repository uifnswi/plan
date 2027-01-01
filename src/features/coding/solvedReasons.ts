import type { SolvedReason } from '@/data/types'

/** solved.ac 요청이 끝나지 못한 이유 */
export const solvedReasons: Record<SolvedReason, string> = {
  key_required: 'solved.ac 연결이 아직 설정되지 않았어요.',
  key_invalid: 'solved.ac 연결 설정이 맞지 않아 불러오지 못했어요.',
  busy: '조회가 몰려 불러오지 못했어요. 1분쯤 뒤에 다시 시도해 주세요.',
  unavailable: 'solved.ac가 응답하지 않아 불러오지 못했어요.',
  not_connected: 'solved.ac 계정이 연결돼 있지 않아요.',
  ended: 'solved.ac 연결이 끝나 불러온 기록을 지웠어요. 다시 연결하면 기록을 다시 불러와요.',
  scope: '풀이 기록을 볼 권한이 없어요. 다시 연결하면서 모든 권한을 허용해 주세요.',
  invalid_state: '연결 요청이 끝났거나 다른 계정에서 시작됐어요. 다시 연결해 주세요.',
}
