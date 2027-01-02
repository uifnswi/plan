/** AI 계획을 시험하는 예시 데이터. REQUIREMENTS.md의 예시 과목에 임의의 분량을 붙였고, 실제 사용자 데이터가 아니다. */
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const ids = { history: uuid(1), toeic: uuid(2), computer: uuid(3), ncs: uuid(4), coding: uuid(5), book: uuid(11), lecture: uuid(12), rc: uuid(13), practice: uuid(14), course: uuid(15), workbook: uuid(16), notes: uuid(17), problems: uuid(18) }
const subject = (id, name, goal, currentLevel, examDate, priority, minimumFrequency, note = null) => ({ id, name, goal, currentLevel, examDate, priority, minimumFrequency, note, archivedAt: null })
const material = (id, subjectId, kind, title, unit, total, completed, sections = []) => ({ id, subjectId, kind, title, unit, total, completed, sections, content: null })
const task = (subjectId, materialId, date, startTime, scope, plannedMinutes, done, minutes = 0) =>
  ({ subjectId, materialId, sectionId: null, date, startTime, scope, plannedMinutes, studiedSeconds: minutes * 60, loggedSeconds: 0, done, doneOn: done ? date : null })

export const options = { today: '2027-01-07', from: '2027-01-08', to: '2027-03-04', dailyMinutes: 360, startTime: '09:00' }
export const sample = () => structuredClone({
  project: { id: uuid(100), startDate: '2027-01-01', endDate: '2027-03-04', status: 'active', availableMinutes: [0, 360, 360, 360, 360, 360, 240], dailyProblemMinimum: 1 },
  subjects: [
    subject(ids.history, '한능검', '1급', '개념 1회독 중', '2027-02-13', 1, '주 5회'),
    subject(ids.toeic, '토익', '800점', '495점', null, 1, '매일', '문법이 약해서 RC를 먼저 하고 싶어요'),
    subject(ids.computer, '컴활', '1급 실기 합격', '실기 준비 중', null, 2, '주 4회'),
    subject(ids.ncs, 'NCS', '공기업 취업 대비', '기초', null, 3, '주 3회'),
    subject(ids.coding, '코딩테스트', '매일 1문제 이상', '백준 실버 3', null, 2, '매일', 'Python으로 풀이'),
  ],
  materials: [
    material(ids.book, ids.history, 'textbook', '한국사 심화 개념서', '쪽', 420, 196, [{ id: 'a', title: '조선 후기', range: '197~250쪽' }, { id: 'b', title: '개항기와 대한제국', range: '251~312쪽' }, { id: 'c', title: '일제 강점기와 현대', range: '313~420쪽' }]),
    material(ids.lecture, ids.history, 'youtube', '한국사 심화 강의', '강', 24, 9, Array.from({ length: 24 }, (_, i) => ({ id: `v${i + 1}`, title: `${i + 1}강`, range: '', done: i < 9, durationSeconds: 1500 + (i * 397) % 2400 }))),
    material(ids.rc, ids.toeic, 'textbook', '토익 RC 기본서', '쪽', 520, 158, [{ id: 'a', title: 'Part 6 문맥 파악', range: '205~288쪽' }]),
    material(ids.practice, ids.toeic, 'textbook', '토익 LC 기본서', '일차', 40, 11),
    material(ids.course, ids.computer, 'course', '액세스 실기 집중반', '강', 32, 4),
    material(ids.workbook, ids.ncs, 'workbook', 'NCS 직업기초능력', '쪽', 460, 63),
    material(ids.notes, ids.computer, 'custom', '함수 정리 노트', '', 0, 0),
    material(ids.problems, ids.coding, 'coding', '백준 실버 문제', '문제', 56, 16),
  ],
  tasks: [
    task(ids.toeic, ids.rc, '2027-01-04', '10:00', '129~143쪽', 60, true, 62),
    task(ids.toeic, ids.rc, '2027-01-05', '10:00', '144~158쪽', 60, true, 58),
    task(ids.history, null, '2027-01-05', '13:00', '', 60, false),
    task(ids.history, ids.book, '2027-01-08', '09:30', '조선 후기, 197~206쪽', 60, false),
    task(ids.computer, null, '2027-01-11', '14:00', '', 90, false),
  ],
  events: ['09', '16', '23', '30'].map((d) => ({ date: `2027-01-${d}`, startTime: '13:00', endTime: '18:00' })),
  settings: { restWeekdays: [0], restDates: ['2027-02-06'] },
  coding: { subjectId: ids.coding, minutes: 40 },
})

/** 2027-01-01에 Gemma 4가 이 예시 데이터로 실제로 답한 시간 나누기. 구간:대상:종류:분:날 수 */
export const gemmaAnswer = {
  summary: '', reasons: [], pace: [["M1", 10], ["M2", 50], ["M3", 4], ["M4", 30], ["M5", 45], ["M6", 5]].map(([r, minutes]) => ({ r, minutes })),
  items: '1:M1:learn:230:2 1:M2:learn:230:2 2:M1:learn:400:5 2:M2:learn:360:5 2:M3:learn:300:7 2:M4:learn:300:7 2:M5:learn:350:4 3:S1:review:400:5 3:S1:practice:400:5 3:M3:learn:300:7 3:M4:learn:300:7 3:M5:learn:400:4 4:S2:review:400:7 4:M3:learn:400:7 4:M4:learn:400:7 4:M5:learn:400:4 4:M6:learn:200:3 5:S2:review:300:7 5:M3:learn:300:7 5:M4:learn:300:7 5:M5:learn:300:4 5:M6:learn:400:3 6:S2:review:300:7 6:M3:learn:300:7 6:M4:learn:300:7 6:M5:learn:300:4 6:M6:learn:400:3 6:S3:practice:200:4 7:S2:practice:400:7 7:M3:learn:400:7 7:M4:learn:400:7 7:M6:learn:400:3 7:S4:practice:200:3 8:S2:practice:400:7 8:M3:learn:400:7 8:M4:learn:400:7 8:M6:learn:400:3 8:S3:practice:200:4 9:S2:practice:400:7 9:M3:learn:400:7 9:M4:learn:400:7 9:M6:learn:80:4'.split(' ').map((line) => { const [p, r, k, m, d] = line.split(':'); return { p: Number(p), r, k, m: Number(m), d: Number(d) } }),
}

/** 서버가 고치기 전에 모델이 시간을 얼마나 제대로 나눴는지 본다. */
export function judgement(data, brief, answer) {
  const free = JSON.parse(brief.text).periods
  const subjectOf = (ref) => brief.subjects.get(ref)?.id ?? brief.materials.get(ref).subjectId
  const asked = (period) => answer.items.filter((i) => i.period === period).reduce((sum, i) => sum + i.minutes, 0)
  const exams = [...brief.subjects.values()].filter((s) => s.examDate)
  return {
    /** 구간마다 나눠 준 시간 / 빈 시간(%). 100에 가까우면 시간을 제대로 읽은 것이다. */
    askedPercent: free.map((p) => Math.round((asked(p.p) / Math.max(1, p.freeMinutes)) * 100)).join(','),
    /** 시험 전인데 그 과목에 시간을 주지 않은 구간 */
    emptyBeforeExam: exams.flatMap((s) => brief.periods.filter((p) => p.from < s.examDate && !answer.items.some((i) => i.period === p.index && subjectOf(i.ref) === s.id)).map((p) => `${s.name} ${p.index}구간`)),
    pace: [...answer.pace].map(([ref, minutes]) => `${brief.materials.get(ref).title} ${minutes}분`).join(', '),
  }
}

/** 여러 모델을 같은 기준으로 견준다. */
export function quality(data, plan) {
  const weeks = (subjectId) => {
    const map = new Map()
    for (const e of plan.entries.filter((x) => x.subjectId === subjectId)) {
      const monday = new Date(Date.parse(e.date) - ((new Date(e.date).getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10)
      map.set(monday, (map.get(monday) ?? new Set()).add(e.date))
    }
    return [...map.values()].map((d) => d.size).join(',')
  }
  return {
    tasks: plan.entries.length,
    hours: Math.round(plan.entries.reduce((sum, e) => sum + e.plannedMinutes, 0) / 60),
    leftovers: plan.leftovers.map((l) => `${data.materials.find((m) => m.id === l.materialId).title} ${l.amount}`),
    goals: plan.goals.filter((g) => g.examDate || g.shortMinutes).map((g) => ({ ...g, subjectId: data.subjects.find((s) => s.id === g.subjectId).name })),
    lowFrequencyWeeks: plan.lowFrequency.reduce((sum, l) => sum + l.weeks, 0),
    hoursBySubject: Object.fromEntries(data.subjects.map((s) => [s.name, Math.round(plan.entries.filter((e) => e.subjectId === s.id).reduce((sum, e) => sum + e.plannedMinutes, 0) / 60)])),
    studyDaysByWeek: Object.fromEntries(data.subjects.map((s) => [s.name, weeks(s.id)])),
    droppedLines: plan.dropped,
  }
}

/** 대화로 고칠 예시. 위의 예시에 앞으로 2주의 일정과 밀린 일정을 더한다. */
export const chatSample = () => {
  const data = sample()
  let n = 200
  const add = (subjectId, materialId, date, startTime, scope, plannedMinutes, rest = {}) => data.tasks.push({ ...task(subjectId, materialId, date, startTime, scope, plannedMinutes, false), id: uuid(n++), title: '일정', locked: false, recorded: false, ...rest })
  data.tasks = data.tasks.map((t) => ({ ...t, id: uuid(n++), title: '일정', locked: false, recorded: t.done }))
  const days = ['08', '09', '11', '12', '13', '14', '15', '16', '18', '19', '20', '21']
  days.forEach((d, i) => {
    if (i) add(ids.history, ids.book, `2027-01-${d}`, '09:00', `${207 + (i - 1) * 10}~${216 + (i - 1) * 10}쪽`, 60)
    add(ids.toeic, ids.rc, `2027-01-${d}`, '10:40', `${159 + i * 10}~${168 + i * 10}쪽`, 90)
    if (i % 2) add(ids.ncs, ids.workbook, `2027-01-${d}`, '19:00', `${64 + i * 5}~${73 + i * 5}쪽`, 60)
  })
  add(ids.computer, ids.course, '2027-01-04', '15:00', '5강', 50)
  add(ids.computer, ids.course, '2027-01-05', '15:00', '6강', 50)
  add(ids.computer, null, '2027-01-06', '15:00', '실습', 50, { studiedSeconds: 600, recorded: true })
  return data
}
