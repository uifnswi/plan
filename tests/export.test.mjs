import assert from 'node:assert/strict'
import test from 'node:test'
import { buildExport, scheduleCsv, studyCsv, toCsv, withoutSecrets } from '../src/data/exportData.ts'

const uid = '00000000-0000-0000-0000-000000000001'
const task = { subjectId: 's', date: '2027-01-02', startTime: '09:00', scope: '', plannedMinutes: 30, studiedSeconds: 0, done: false, doneOn: null, loggedSeconds: 0 }
const at = (hour, minute) => new Date(2027, 0, 2, hour, minute).toISOString()
const source = {
  currentProjectId: 'p',
  projects: [{ id: 'p', name: '겨울', startDate: '2027-01-01', endDate: '2027-02-01', status: 'active' }],
  subjects: [{ id: 's', projectId: 'p', name: '토익', goal: '800점' }],
  tasks: [
    { ...task, id: 'timed', title: '=cmd()', materialId: 'm', sectionId: 'one', studiedSeconds: 700, done: true, doneOn: '2027-01-03', loggedSeconds: 60 },
    { ...task, id: 'open', title: '단어, "숙어"', startTime: '08:00' },
  ],
  fixedEvents: [{ id: 'f', title: '아르바이트', date: '2027-01-02', startTime: '13:00', endTime: '18:00', repeatId: null }],
  materials: [{
    id: 'm', subjectId: 's', kind: 'textbook', title: '교재', source: '', unit: '쪽', total: 10, completed: 4,
    sections: [{ id: 'one', title: '1장', range: '', done: false, url: 'https://a.test/?token=LEAK&v=1' }, { id: 'two', title: '2장', range: '', done: false }],
    content: { type: 'file', name: 'book.pdf', mimeType: 'application/pdf', size: 5, pages: 10, path: `${uid}/m/v1` },
  }, {
    id: 'link', subjectId: 's', kind: 'course', title: '강의', source: '', unit: '강', total: 1, completed: 0, sections: [],
    content: { type: 'link', url: 'https://me:LEAK@a.test/watch?list=PL1&access_token=LEAK#id_token=LEAK' },
  }],
  problems: [{ projectId: 'p', number: 1000, title: 'A+B', difficulty: '브론즈 V', category: '수학', url: 'https://www.acmicpc.net/problem/1000', solvedOn: null }],
  attempts: [{ projectId: 'p', id: 'try', number: 1000, result: 'hint', triedOn: '2027-01-05', createdAt: '2027-01-05T00:00:00Z' }],
  externalSolves: [{ problemId: 5, subId: '', number: 5, title: 'x', label: null, link: null, level: 3, solvedOn: '2027-01-05' }],
  codingSettings: [{ projectId: 'p', subjectId: 's', language: 'Python', currentLevel: null, targetLevel: 8, mode: 'auto', tags: [], minutes: 40, startTime: '19:00', levelSetAt: '2027-01-05T00:00:00Z' }],
  sessions: [
    { id: 'a', taskId: 'timed', kind: 'study', startedAt: at(9, 0), endedAt: at(9, 5), creditedSeconds: null },
    { id: 'b', taskId: 'timed', kind: 'break', startedAt: at(9, 5), endedAt: at(9, 10), creditedSeconds: null },
    { id: 'c', taskId: 'timed', kind: 'study', startedAt: at(9, 10), endedAt: at(9, 11), creditedSeconds: 100 },
    { id: 'd', taskId: 'open', kind: 'study', startedAt: at(10, 0), endedAt: null, creditedSeconds: null },
  ],
  kept: [{
    ...task, id: 'deleted', title: '지운 공부', date: '2027-01-05', studiedSeconds: 90, deletedAt: at(12, 0),
    sessions: [{ id: 'e', kind: 'study', startedAt: new Date(2027, 0, 5, 9, 0).toISOString(), endedAt: new Date(2027, 0, 5, 9, 1).toISOString(), creditedSeconds: null }],
  }],
  archivePeriods: [{ id: 'z', projectId: null, subjectId: 's', startedAt: '2027-01-02T00:00:00Z', endedAt: '2027-01-03T00:00:00Z', recordedAt: '2027-01-02T00:00:00Z' }],
  settings: { notifications: { exam: true, schedule: true, missed: true, replan: true }, restWeekdays: [0], restDates: [] },
}

test('the JSON export keeps study data and progress without account or secret values', () => {
  const data = JSON.parse(JSON.stringify(buildExport(source, '2027-01-04T00:00:00Z')))
  assert.equal(data.subjects[0].progress, 0.5)
  assert.deepEqual(data.materials[0].sections.map((s) => s.done), [true, false])
  assert.deepEqual([data.materials[0].completed, data.materials[0].total], [4, 10])
  assert.equal(data.materials[0].content.storedOn, 'server')
  assert.equal(data.materials[1].content.url, 'https://a.test/watch?list=PL1')
  assert.equal(data.timerSessions.length, 4)
  assert.equal(data.deletedTaskRecords[0].sessions.length, 1)
  assert.equal(data.baekjoonProblems.length, 1)
  assert.deepEqual([data.baekjoonAttempts[0].result, data.codingSettings[0].language], ['hint', 'Python'])
  assert.equal(data.solvedAcSolves.length, 1)
  assert.deepEqual(data.archivePeriods, source.archivePeriods)
  assert.deepEqual(data.settings.restWeekdays, [0])
  const text = JSON.stringify(data)
  assert.ok(!text.includes('LEAK'))
  assert.ok(!text.includes(uid))
})

test('archived subjects and projects stay in every export with their state', () => {
  const archived = {
    ...source,
    projects: [{ ...source.projects[0], status: 'completed' }],
    subjects: [{ ...source.subjects[0], archivedAt: '2027-01-06T00:00:00Z' }],
  }
  const data = buildExport(archived, '2027-01-07T00:00:00Z')
  assert.equal(data.projects[0].status, 'completed')
  assert.equal(data.subjects[0].archivedAt, '2027-01-06T00:00:00Z')
  const before = buildExport(source, '2027-01-07T00:00:00Z')
  for (const part of ['tasks', 'materials', 'baekjoonProblems', 'timerSessions', 'deletedTaskRecords']) assert.deepEqual(data[part], before[part])
  assert.equal(scheduleCsv(archived), scheduleCsv(source))
  assert.equal(studyCsv(archived), studyCsv(source))
})

test('ordinary lecture addresses stay usable', () => {
  const url = 'https://www.youtube.com/watch?v=aaaaaaaaaaa&list=PL1&index=3&t=10'
  assert.equal(withoutSecrets(url), url)
  assert.equal(withoutSecrets('not a url'), '')
})

test('CSV opens safely in a spreadsheet', () => {
  assert.equal(toCsv([['a,b', '"c"', '=1+1', -5, null, '줄\n바꿈']]), '\uFEFF"a,b","""c""",\'=1+1,-5,,"줄\n바꿈"\r\n')
  const lines = scheduleCsv(source).split('\r\n')
  assert.equal(lines.length, 5)
  assert.match(lines[1], /^학습,2027-01-02,08:00,,30,겨울,토익,"단어, ""숙어""",/)
  assert.match(lines[2], /'=cmd\(\),,교재,1장,완료,2027-01-03,760$/)
  assert.match(lines[3], /^고정,2027-01-02,13:00,18:00/)
})

test('study records add up to the time on each schedule', () => {
  const rows = studyCsv(source).trim().split('\r\n').slice(1).map((line) => line.split(','))
  assert.deepEqual(rows.map((r) => [r[0], r[1], r[5]]), [
    ['구간 없는 타이머', '2027-01-02', '300'], ['타이머', '2027-01-02', '300'], ['휴식', '2027-01-02', '300'], ['타이머', '2027-01-02', '100'], ['직접 입력', '2027-01-03', '60'],
    ['구간 없는 타이머', '2027-01-05', '30'], ['타이머', '2027-01-05', '60'],
  ])
  assert.deepEqual(rows.map((r) => r.at(-1)), ['', '', '', '', '', '지운 일정', '지운 일정'])
  const studied = rows.filter((r) => r[0] !== '휴식').reduce((sum, r) => sum + Number(r[5]), 0)
  assert.equal(studied, 850)
})
