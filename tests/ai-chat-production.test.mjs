/** 2027-01-02에 운영에서 쓴 말과 그때 잘못 나온 답. 과목은 예시 데이터이고 사용자의 기록은 넣지 않았다. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { adjust, forecast } from '../supabase/functions/study-plan/adjust.ts'
import { answerOf, buildChatBrief, isCancel, readReply } from '../supabase/functions/study-plan/chat.ts'
import { asksProgress, resolveNames } from '../supabase/functions/study-plan/words.ts'
import { chatSample, ids } from './ai/sample.mjs'

const today = '2027-01-07'
const addDays = (day, n) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10)
/** 과목 이름을 차례로 바꾼 예시 데이터 */
const named = (...names) => { const data = chatSample(); names.forEach((n, i) => { if (n) data.subjects[i].name = n }); return data }
const REAL = named('한능검', '토익', '컴활 1급', null, '코테')
const TWO = named('한능검', '토익', '컴활 1급', '컴활 2급')
const say = (text, answer = {}, { data = REAL, history = [], day = today } = {}) => {
  const brief = buildChatBrief(data, day, text, history, [])
  const understood = readReply(JSON.stringify({ reply: '', question: '', remember: '', ops: [], ...answer }), brief, data, day)
  const reply = answerOf(data, day, understood, brief.text)
  return { ops: understood.ops, text: reply.text, kind: reply.detail.kind, detail: reply.detail, next: [...history, { role: 'user', text, day }, { role: 'assistant', text: reply.text, day }] }
}
const exam = (subjectId, value) => [{ op: 'goal', subjectId, field: 'examDate', value }]
const more = (ref, rest = {}) => ({ op: 'weight', ref, direction: 'more', ...rest })

const GUESS = '현재 계획된 공부 속도로는 목표를 달성하기 어려워 보여요. 부족한 부분을 채울 수 있도록 계획을 조정해 볼까요?'
test('whether the goal can be reached is always calculated, never guessed by the model', () => {
  for (const answer of [{ reply: GUESS }, { reply: '충분히 달성할 수 있어요.' }, {}, { question: '어느 과목이요?' }, { ops: [{ op: 'check' }] }]) {
    for (const text of ['지금 공부 속도로 목표를 달성할 수 있을까?', '이대로면 합격할 수 있어?', '시험 전까지 다 끝낼 수 있나?', '목표 달성 가능한지 알려 줘']) {
      const r = say(text, answer)
      assert.equal(r.kind, 'forecast', `${text} ${JSON.stringify(answer)}`)
      assert.doesNotMatch(r.text, /어려워 보여요|충분히/)
      assert.match(r.text, /데이터가 부족해, 달성할 수 있는지 아직 판단할 수 없어요/)
      assert.deepEqual(r.ops, [])
    }
  }
  // 다르게 물어도 AI의 판단은 답에 나가지 않는다.
  assert.equal(say('요즘 나 잘하고 있어?', { reply: GUESS }).kind, 'forecast')
  const advice = say('토익은 뭐부터 할까?', { reply: '문법부터 보세요. 이 속도면 목표를 달성할 수 있어요.' })
  assert.deepEqual([advice.kind, advice.text], ['advice', '문법부터 보세요.'])
  for (const text of ['어떻게 하면 목표를 달성할 수 있을까?', '내일 쉬어도 될까?', '다음 주까지 끝낼 수 있게 배치해 줘', '목표가 뭐야?']) assert.equal(asksProgress(text), false, text)
  // 바꿔 달라는 말이 함께 있으면 그 요청을 계산한다.
  assert.equal(say('토익 비중을 50% 늘리면 목표를 달성할 수 있을까?', { ops: [more('S2')] }).kind, 'change')
})

/** 지난 열흘 동안 하루 minutes분씩 공부한 과목. 하루에 10쪽을 끝냈다. */
const studied = (minutes, { left = 100, ...change } = {}) => {
  const data = chatSample()
  data.subjects = data.subjects.filter((s) => s.id === ids.history)
  data.materials = data.materials.filter((m) => m.id === ids.book).map((m) => ({ ...m, total: m.completed + left, sections: [] }))
  const base = data.tasks.find((t) => t.done)
  data.tasks = Array.from({ length: 10 }, (_, i) => ({ ...base, id: `done-${i}`, subjectId: ids.history, materialId: ids.book, scope: `${i * 10 + 1}~${i * 10 + 10}쪽`, date: addDays(today, -i - 1), doneOn: addDays(today, -i - 1), studiedSeconds: minutes * 60, loggedSeconds: 0 }))
  return Object.assign(data, change)
}
test('records, what is left, the exam date and the free time decide the answer', () => {
  const row = (data) => forecast(data, today)[0]
  const enough = row(studied(60))
  assert.deepEqual([enough.verdict, enough.neededMinutes, enough.measured, enough.missing], ['enough', 600, true, []])
  assert.equal(enough.until, '2027-02-12', 'the day before the exam')
  const short = row(studied(60, { left: 1000 }))
  assert.equal(short.verdict, 'short')
  // 시험이 가까우면 같은 기록과 분량이어도 모자란다.
  const soon = studied(60)
  soon.subjects[0].examDate = '2027-01-12'
  assert.equal(row(soon).verdict, 'short')
  // 쓸 수 있는 시간이 없으면 기록이 좋아도 모자란다. 쉬는 날, 하루 한도, 고정 일정, 다른 과목의 일정을 모두 뺀다.
  const days = Array.from({ length: 40 }, (_, i) => addDays(today, i))
  const limited = studied(60)
  limited.project.dayLimits = Object.fromEntries(days.map((d) => [d, 10]))
  const full = studied(60, { events: days.map((date) => ({ date, startTime: '00:00', endTime: '23:59' })) })
  const resting = studied(60)
  resting.settings = { ...resting.settings, restDates: days }
  const other = studied(60)
  other.subjects.push({ ...chatSample().subjects.find((s) => s.id === ids.toeic) })
  other.tasks.push(...days.map((date, i) => ({ ...other.tasks[0], id: `other-${i}`, subjectId: ids.toeic, materialId: null, date, doneOn: null, done: false, studiedSeconds: 0, recorded: false, startTime: '10:00', plannedMinutes: 360 })))
  for (const [data, why] of [[limited, 'limit'], [full, 'events'], [resting, 'rest'], [other, 'other subjects']]) {
    const r = row(data)
    assert.ok(r.availableMinutes < enough.availableMinutes && r.expectedMinutes <= r.availableMinutes, why)
    assert.equal(r.verdict, 'short', why)
  }
  assert.match(answerOf(limited, today, { ops: [], check: true }).text, /쓸 수 있는 시간이 약/)
  const { text } = answerOf(studied(60, { left: 1000 }), today, { ops: [], check: true })
  assert.match(text, new RegExp(`필요한데 지금 속도로 공부할 시간이 .*모자라요\\. .*점수나 급수는 알 수 없어요`))
})

test('missing data is said and never turned into a verdict', () => {
  const row = (data) => forecast(data, today)[0]
  const few = studied(60)
  few.tasks = few.tasks.slice(0, 2)
  assert.deepEqual([row(few).verdict, row(few).missing], ['unknown', ['records']])
  const none = studied(60, { materials: [] })
  assert.deepEqual([row(none).verdict, row(none).missing], ['unknown', ['amount']])
  const blank = studied(60)
  blank.materials.push({ ...blank.materials[0], id: ids.notes, total: 0, completed: 0 })
  assert.deepEqual([row(blank).verdict, row(blank).missing], ['unknown', ['amount']], 'one material without an amount')
  const guessed = studied(60)
  for (const t of guessed.tasks) t.scope = ''
  assert.deepEqual([row(guessed).verdict, row(guessed).missing], ['unknown', ['pace']], 'the hours per page are only a guess')
  assert.match(answerOf(guessed, today, { ops: [], check: true }).text, /분량마다 걸리는 시간을 알 데이터가 부족해/)
  // 다 끝낸 자료는 기록이 없어도 남은 것이 없다.
  const finished = studied(60, { left: 0 })
  finished.tasks = []
  assert.equal(row(finished).verdict, 'enough')
  assert.match(answerOf(finished, today, { ops: [], check: true }).text, /남은 분량이 없어요/)
})

test('short names, other names and spacing find the registered subject', () => {
  const names = ['한국사능력검정시험', '코딩테스트', '컴활 1급', '토익']
  for (const [said, want] of [['컴활시험이', '컴활 1급시험이'], ['컴활1급을', '컴활 1급을'], ['컴퓨터 활용 능력 비중', '컴활 1급 비중'], ['컴퓨터활용능력 1급은', '컴활 1급은'], ['한능검을', '한국사능력검정시험을'], ['한국사 공부', '한국사능력검정시험 공부'], ['코테만', '코딩테스트만'], ['코딩 테스트는', '코딩테스트는'], ['TOEIC을', '토익을']]) assert.equal(resolveNames(said, names).text, want)
  assert.equal(resolveNames('한국사능력검정시험이랑 코딩테스트', ['한능검', '코테']).text, '한능검이랑 코테', 'both ways')
  // 과목이 아니거나 등록하지 않은 것은 그대로 둔다.
  for (const said of ['한국사람이', '컴활 2급 시험', '목토 익숙해', '정처기 시험']) assert.deepEqual(resolveNames(said, names), { text: said, unclear: [] })
  assert.equal(resolveNames('한국사 심화 강의를 늘려 줘', names, ['한국사 심화 강의']).text, '한국사 심화 강의를 늘려 줘', 'a material title stays')
  assert.equal(resolveNames('컴활을 늘려 줘', ['컴활', '컴활 1급']).text, '컴활을 늘려 줘', 'the exact name wins')
})

test('the sentences that failed in production', () => {
  // 시험일이 없으면 과목을 되묻지 않고 바로 새 시험일을 묻는다. AI가 과목을 고르지 못했어도 같다.
  for (const answer of [{}, { ops: [{ op: 'exam' }] }, { ops: [{ op: 'exam', ref: 'S1' }] }, { question: '어느 과목이요?' }]) {
    const first = say('컴활시험이 2주 미뤄졌어', answer)
    assert.match(first.text, /^컴활 1급의 시험일이 아직 정해져 있지 않아요/)
    assert.deepEqual(say('1/15', {}, { history: first.next }).ops, exam(ids.computer, '2027-01-15'))
  }
  const change = (text, ops, data = REAL) => say(text, { ops }, { data }).ops.map(({ op, subjectId, percent, others }) => [op, data.subjects.find((s) => s.id === subjectId)?.name, percent, ...(others ? ['others'] : [])])
  assert.deepEqual(change('컴활 비중을 늘려 줘', [more('S1')]), [['weight', '컴활 1급', 30]], 'the words win over the model')
  assert.deepEqual(change('컴활 비중을 늘려 줘', [more('S3'), { op: 'goal', ref: 'S3', field: 'goal', value: '1급' }]), [['weight', '컴활 1급', 30]], 'the grade in the name is not a new goal')
  const LONG = named('한국사능력검정시험', null, null, null, '코딩테스트')
  assert.deepEqual(change('한능검 시험이 미뤄졌으니 다른 과목 비중을 늘려 줘', [{ op: 'weight', ref: 'S1', direction: 'less' }], LONG), [['weight', '한국사능력검정시험', 30, 'others']])
  assert.deepEqual(change('이번 주는 코테만 집중하고 싶어', [{ op: 'focus', ref: 'S5', when: 'D1' }], LONG), [['focus', '코딩테스트', undefined]])
  for (const text of ['한능검 시험이 2주 미뤄졌어', '한능검시험이 2주 미뤄졌어', '한능검이 2주 미뤄졌어']) assert.deepEqual(say(text, {}, { data: LONG }).ops, exam(ids.history, '2027-02-27'), text)
  assert.deepEqual(say('한능검 강의가 2주 밀렸어', { ops: [{ op: 'overdue' }] }, { data: LONG }).ops.map((o) => o.op), ['overdue'], 'the name has the word exam in it')
  assert.equal(isCancel('컴활 바꾼 계획 취소해 줘', REAL, today), false, 'a subject was named')
})

test('a name that fits several subjects is asked about, and the answer continues the request', () => {
  for (const answer of [{}, { ops: [{ op: 'exam', ref: 'S3' }] }]) {
    const first = say('컴활시험이 2주 미뤄졌어', answer, { data: TWO })
    assert.match(first.text, /"컴활"에 맞는 과목이 컴활 1급, 컴활 2급이에요\. 어느 과목인가요\?/)
    assert.deepEqual(first.ops, [], 'the model may not pick one')
    for (const text of ['2급이요', '컴활 2급', '컴활2급이야']) {
      const second = say(text, {}, { data: TWO, history: first.next })
      assert.match(second.text, /^컴활 2급의 시험일이 아직/, text)
      assert.deepEqual(say('2월 20일이야', {}, { data: TWO, history: second.next }).ops, exam(ids.ncs, '2027-02-20'))
    }
    assert.deepEqual(say('됐고 토익 비중을 늘려 줘', {}, { data: TWO, history: first.next }).ops.map((o) => o.subjectId), [ids.toeic], 'another request is its own')
  }
  const weight = say('컴활 비중을 50% 늘려 줘', { ops: [more('S3')] }, { data: TWO })
  assert.equal(weight.kind, 'question')
  const [op] = say('1급', { ops: [more('S4')] }, { data: TWO, history: weight.next }).ops
  assert.deepEqual([op.op, op.subjectId, op.percent], ['weight', ids.computer, 50])
  assert.deepEqual(say('컴활 2급 비중을 늘려 줘', { ops: [more('S3')] }, { data: TWO }).ops.map((o) => o.subjectId), [ids.ncs])
  assert.equal(say('내일은 쉴래', { ops: [{ op: 'rest', when: 'D1' }] }, { data: TWO }).kind, 'change')
})

test('the days that are named are the days that are counted', () => {
  // 운영에서는 1월 2일~7일의 엿새를 "마지막 10일"이라고 썼다.
  const note = (day, end, value) => { const data = chatSample(); data.project.endDate = end; return adjust(data, day, exam(ids.computer, value)).notes.join('\n') }
  assert.match(note('2027-01-02', '2027-01-07', '2027-01-15'), /프로젝트 마지막 6일\(1월 2일~7일\)/)
  assert.match(note(today, '2027-03-04', '2027-01-12'), /새 시험일 직전 5일\(1월 7일~11일\)/)
  assert.match(note(today, '2027-03-04', '2027-02-20'), /새 시험일 직전 10일\(2월 10일~19일\)/)
  for (let n = 1; n <= 20; n++) {
    const [, count, a, , b] = /(\d+)일\(1월 (\d+)일(?:~(\d+월 )?(\d+)일)?\)/.exec(note(today, '2027-03-04', addDays(today, n)).replace(/2월/g, '1월')) ?? []
    if (count) assert.equal(Number(count), Number(b ?? a) - Number(a) + 1, `${n}`)
  }
})
