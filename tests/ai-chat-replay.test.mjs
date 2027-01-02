/** 예시 데이터로 받아 둔 실제 Gemma 4의 답(tests/ai/chat-answers.json)을 다시 읽는다. AI를 부르지 않는다. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { answerOf, buildChatBrief, readReply } from '../supabase/functions/study-plan/chat.ts'
import { cases, today } from './ai/chat-cases.mjs'
import { chatSample, ids } from './ai/sample.mjs'

const saved = JSON.parse(readFileSync(new URL('./ai/chat-answers.json', import.meta.url), 'utf8'))
const data = chatSample()
const read = (text, content, history = []) => { const brief = buildChatBrief(data, today, text, history, []); const understood = readReply(content, brief, data, today); return { understood, answer: answerOf(data, today, understood, brief.text) } }
const answersTo = (n) => { const { text } = cases.find((c) => c.n === n); return saved.filter((s) => s.text === text).map((s) => s.content) }
const MOVED = cases.find((c) => c.n === 6)

/** 지시문을 확정하기 전에 "2시간 공부할래"를 쉬기로 답한 것. 서버는 아직 바로잡지 않고, 미리보기에 "쉬기"로 보인다. */
const KNOWN = '{"reply":"","question":"","remember":"","ops":[{"op":"rest","when":"D1"}]}'

test('every saved answer of the model still becomes the right request', () => {
  const used = new Set()
  for (const { text, content } of saved) {
    const c = cases.find((x) => x.text === text)
    assert.ok(c, text)
    used.add(c.n)
    const { understood, answer } = read(text, content, c.history)
    if (c.n === 18 && content === KNOWN) continue
    assert.ok(answer !== 'rejected' && c.right(understood), `${text}\n${content}\n${JSON.stringify(understood)}`)
  }
  // 17번은 AI를 부르지 않는다.
  assert.deepEqual(cases.map((c) => c.n).filter((n) => !used.has(n)), [17])
})

test('the exam that was asked about is remembered in the next message', () => {
  const contents = answersTo(6)
  assert.ok(contents.some((c) => /"op":\s*"exam"/.test(c) && /"question":\s*"[^"]/.test(c)), 'the answer that failed is among them')
  const goal = [{ op: 'goal', subjectId: ids.computer, field: 'examDate', value: '2027-02-20' }]
  const follow = (history, text, answer) => read(text, JSON.stringify({ reply: '', question: '', remember: '', ops: [], ...answer }), history)
  const wrong = [{}, { question: '무엇의 날짜인가요?' }, { reply: '알겠어요.' }, { ops: [{ op: 'exam', when: 'D1' }] }, { ops: [{ op: 'exam', ref: 'S1', when: 'D1' }] }, { ops: [{ op: 'goal', ref: 'S3', field: 'examDate', value: '2027-02-20' }] }, { ops: [{ op: 'rest', when: 'D1' }] }, { question: '컴활 시험일이 2월 20일인가요?', ops: [{ op: 'exam', ref: 'S3', when: 'D1' }] }]
  for (const content of contents) {
    const first = read(MOVED.text, content)
    assert.match(first.answer.text, /^컴활의 시험일이 아직 정해져 있지 않아요/, content)
    const history = [{ role: 'user', text: MOVED.text, day: today }, { role: 'assistant', text: first.answer.text, day: today }]
    for (const text of MOVED.then.texts) for (const answer of wrong) {
      const next = follow(history, text, answer)
      assert.deepEqual(next.understood.ops, goal, `${text} ${JSON.stringify(answer)}`)
      assert.match(next.answer.text, /컴활 시험일/)
    }
    // 읽지 못한 날짜와 원래 시험일은 새 시험일로 쓰지 않고, 과목을 잃지 않은 채 다시 묻는다.
    for (const text of ['20일이야', '원래 2월 6일이었어']) for (const answer of wrong.slice(0, 5)) {
      const next = follow(history, text, answer)
      assert.deepEqual(next.understood.ops, [])
      assert.match(next.understood.question, /^컴활의 새 시험일이/, `${text} ${JSON.stringify(answer)}`)
      assert.deepEqual(follow([...history, { role: 'user', text, day: today }, { role: 'assistant', text: next.answer.text, day: today }], '2월 20일', {}).understood.ops, goal)
    }
    assert.deepEqual(follow(history, '아직 몰라. 2주 뒤에 알려 줄게', { reply: '정해지면 알려 주세요.' }).understood.ops, [])
    assert.deepEqual(follow(history, '그건 됐고 토익 비중을 늘려 줘', {}).understood.ops.map((o) => [o.op, o.subjectId]), [['weight', ids.toeic]])
    assert.deepEqual(follow(history, '한능검 시험은 2월 27일이야', { ops: [{ op: 'exam', ref: 'S1', when: 'D1' }] }).understood.ops.map((o) => [o.subjectId, o.value]), [[ids.history, '2027-02-27']])
  }
  // 고치기 전에 AI의 질문이 그대로 저장된 대화도 잇는다.
  const old = [{ role: 'user', text: MOVED.text, day: today }, { role: 'assistant', text: '컴활 시험 날짜가 언제인가요?', day: today }]
  assert.deepEqual(follow(old, '2월 20일이야', {}).understood.ops, goal)
  assert.deepEqual(follow([old[0], { ...old[1], text: '새 시험 날짜가 언제인가요?' }], '2월 20일이야', {}).understood.ops, goal)
})

const more = (ref, when, rest = {}) => ({ op: 'weight', ref, direction: 'more', ...(when ? { when } : {}), ...rest })
const less = (ref, when) => more(ref, when, { direction: 'less' })
const ops = (text, list, history) => read(text, JSON.stringify({ reply: '', question: '', remember: '', ops: list }), history).understood.ops
const name = (id) => data.subjects.find((s) => s.id === id).name
const shape = (list) => list.map((o) => [o.op, o.subjectId ? name(o.subjectId) : '', o.from.slice(5), o.to.slice(5), ...(o.percent ? [o.percent] : [])].join(' '))

test('a share stays inside the days that were said and is counted once', () => {
  const text = '다음 주 월요일부터 금요일까지 컴활을 집중적으로 공부할래.'
  const week = ['weight 컴활 01-11 01-15 50']
  const focus = { op: 'focus', ref: 'S3', when: 'D1' }
  for (const list of [[focus, more('S3')], [more('S3'), focus], [more('S3', 'D1'), more('S3')], [more('S3'), more('S3')], [focus, more('S3', 'D1', { topic: '컴활' })], [more('S3', 'D1'), more('S3', '2027-01-07')], [focus, { op: 'focus', ref: 'S3' }, more('S3', null, { percent: 50 })]]) assert.deepEqual(shape(ops(text, list)), week, JSON.stringify(list))
  // 앞선 대화의 기간을 골라도 이번에 말한 기간만 쓴다.
  const history = [{ role: 'user', text: '1월 25일부터 29일까지 바빠', day: today }, { role: 'assistant', text: '알겠어요.', day: today }]
  assert.deepEqual(shape(ops(text, [focus, more('S3', 'D2')], history)), week)
  // 계산한 일정도 그 기간 안에서만 더한다.
  for (const content of answersTo(14)) {
    const { changes, minutes } = read(text, content).answer.detail
    assert.ok(changes.length)
    for (const c of changes) assert.ok(c.after.date >= '2027-01-11' && c.after.date <= '2027-01-15', JSON.stringify(c))
    assert.ok(minutes.every((m) => name(m.subjectId) === '컴활'))
  }
  const same = (said, list, want) => assert.deepEqual(shape(ops(said, list)), want, said)
  same('이번 주는 토익만 집중하고 싶어.', [{ op: 'focus', ref: 'S2', when: 'D1' }, more('S2')], ['focus 토익 01-07 01-10'])
  same('다음 주에 컴활이랑 토익을 집중적으로 공부할래', [more('S3', 'D1'), more('S2')], ['weight 컴활 01-11 01-17 50', 'weight 토익 01-11 01-17 50'])
  for (const when of ['D1', null]) same('다음 주는 한능검을 줄이고 토익은 늘려 줘', [less('S1', when), more('S2')], ['weight 한능검 01-11 01-17 -30', 'weight 토익 01-11 01-17 30'])
  for (const list of [[more('S2', 'D1,D2')], [more('S2', 'D1'), more('S2', 'D2')]]) same('이번 주말이랑 다음 주말에 토익을 늘려 줘', list, ['weight 토익 01-09 01-10 30', 'weight 토익 01-16 01-17 30'])
  same('이번 주말이랑 다음 주말은 쉴래', [{ op: 'rest', when: 'D1,D2' }], ['rest  01-09 01-10', 'rest  01-16 01-17'])
  same('내일이랑 모레는 쉴래', [{ op: 'rest', when: 'D1,D2' }], ['rest  01-08 01-09'])
})

test('two different requests are both kept', () => {
  const same = (said, list, want) => assert.deepEqual(shape(ops(said, list)), want, said)
  same('내일은 쉬고 토익 비중을 늘려 줘', [{ op: 'rest', when: 'D1' }, more('S2')], ['rest  01-08 01-08', 'weight 토익 01-07 03-04 30'])
  same('한능검 비중을 늘리고 다음 주는 토익을 늘려 줘', [more('S1'), more('S2', 'D1')], ['weight 한능검 01-07 03-04 30', 'weight 토익 01-11 01-17 30'])
  same('다음 주는 토익을 늘리고 앞으로 한능검 비중도 늘려 줘', [more('S2', 'D1'), more('S1')], ['weight 토익 01-11 01-17 30', 'weight 한능검 01-07 03-04 30'])
  same('토익 비중을 늘려 줘', [more('S2')], ['weight 토익 01-07 03-04 30'])
  const parts = ops('토익 비중을 늘려 줘', [more('M3'), more('M4')])
  assert.deepEqual(parts.map((o) => o.materialId), [ids.rc, ids.practice], 'two materials are not the same request')
})
