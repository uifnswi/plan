import type { SolvedReason } from '@/data/types'

/** solved.ac 요청이 끝나지 못한 이유 */
export const solvedReasons: Record<SolvedReason, string> = {
  key_required: 'solved.ac 연결이 아직 설정되지 않았어요.',
  key_invalid: 'solved.ac가 이 앱의 키를 받아들이지 않아 불러오지 못했어요. solved.ac 개발자 화면에서 앱 상태와 키를 확인해 주세요.',
  busy: '조회가 몰려 불러오지 못했어요. 1분쯤 뒤에 다시 시도해 주세요.',
  unavailable: 'solved.ac가 응답하지 않아 불러오지 못했어요. 잠시 뒤에 다시 시도해 주세요.',
  rejected: 'solved.ac가 검색 조건을 알아듣지 못했어요. 학습 설정에서 학습 방식이나 유형을 바꿔 보세요.',
  not_connected: 'solved.ac 계정이 연결돼 있지 않아요.',
  ended: 'solved.ac 연결이 끝나 불러온 기록을 지웠어요. 다시 연결하면 기록을 다시 불러와요.',
  scope: '풀이 기록을 볼 권한이 없어요. 다시 연결하면서 모든 권한을 허용해 주세요.',
  invalid_state: '연결 요청이 끝났거나 다른 계정에서 시작됐어요. 다시 연결해 주세요.',
}
