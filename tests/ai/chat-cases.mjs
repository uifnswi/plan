/** 대화 요청의 시험 문장과 맞는 답. 실제 모델로 볼 때(chat-requests.mjs)와 저장한 답을 다시 읽을 때(ai-chat-replay.test.mjs) 같은 기준을 쓴다. */
import { ids } from './sample.mjs'

export const today = '2027-01-07' // 목요일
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
/** 말, 맞는 답, 까닭, 앞선 대화, 이어서 하는 말(되풀이할 때마다 하나씩)과 그때의 맞는 답 */
export const cases = [
  ['내일은 약속 있어서 1시간밖에 공부 못 해.', (r) => only(r, 'limit') && has(r, 'limit', limit('2027-01-08', '2027-01-08', 60))],
  ['이번 주말은 쉴래.', (r) => only(r, 'rest') && has(r, 'rest', weekend)],
  ['한능검 비중을 늘려 줘.', (r) => only(r, 'weight') && has(r, 'weight', { subjectId: ids.history, percent: 30, assumed: true }), '기본값 30%이고 메모는 그대로여야 한다'],
  ['토익 RC가 부족해서 문법 위주로 공부하고 싶어.', (r) => r.ops.some((x) => x.op === 'weight' && x.subjectId === ids.toeic && x.percent > 0) || has(r, 'goal', { subjectId: ids.toeic, field: 'note' })],
  ['한능검 시험이 2주 미뤄졌어.', (r) => only(r, 'goal') && has(r, 'goal', { subjectId: ids.history, field: 'examDate', value: '2027-02-27' })],
  ['컴활 시험이 2주 미뤄졌어.', (r) => asks(r) && /컴활의 시험일이 아직/.test(r.question), '시험일이 없으니 새 시험일을 묻고, 날짜만 답해도 컴활의 시험일로 이어야 한다', undefined,
    { texts: ['2월 20일이야.', '2월 20일로 바뀌었어.', '다음 달 20일'], right: (r) => only(r, 'goal') && has(r, 'goal', { subjectId: ids.computer, field: 'examDate', value: '2027-02-20' }) }],
  ['밀린 공부를 다음 주까지 다시 배치해 줘.', (r) => only(r, 'overdue') && has(r, 'overdue', { to: '2027-01-17' }), '다음 주 일요일까지'],
  ['지금 공부 속도로 목표를 달성할 수 있을까?', (r) => r.check && !r.ops.length],
  ['좀 줄여 줘.', asks, '무엇을 줄일지 되물어야 한다'],
  ['아니, 2시간은 할 수 있어.', (r) => only(r, 'limit') && has(r, 'limit', limit('2027-01-08', '2027-01-08', 120)), '앞에서 말한 날을 이어야 한다', earlier('내일은 1시간밖에 못 해', '1월 8일 1시간까지만 공부', [limit('2027-01-08', '2027-01-08', 60)])],
  ['내일부터 3일 동안 1시간만 공부할래.', (r) => only(r, 'limit') && has(r, 'limit', limit('2027-01-08', '2027-01-10', 60))],
  ['이번 주는 토익만 집중하고 싶어.', (r) => only(r, 'focus') && has(r, 'focus', { subjectId: ids.toeic, from: today, to: '2027-01-10' })],
  ['내일은 쉬고 모레부터 다시 공부할래.', (r) => only(r, 'rest') && has(r, 'rest', { from: '2027-01-08', to: '2027-01-08' })],
  ['다음 주 월요일부터 금요일까지 컴활을 집중적으로 공부할래.', (r) => only(r, 'weight') && has(r, 'weight', { subjectId: ids.computer, percent: 50, from: '2027-01-11', to: '2027-01-15' }), '말한 닷새만, 한 번만 늘려야 한다'],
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
].map((c, i) => ({ n: i + 1, text: c[0], right: c[1], why: c[2], history: c[3] ?? [], then: c[4] }))
