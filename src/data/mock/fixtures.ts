import { dateRange, weekdayOf } from '@/lib/date'
import type { FixedEvent, Material, MaterialSection, Project, Settings, StudyTask, Subject } from '../types'

export const TODAY = '2027-01-21'

export const project: Project = {
  id: 'winter-2027',
  name: '2027 겨울방학 학습 계획',
  startDate: '2027-01-08',
  endDate: '2027-03-04',
  status: 'active',
}

export const pastProject: Project = {
  id: 'summer-2026',
  name: '2026 여름방학 학습 계획',
  startDate: '2026-07-01',
  endDate: '2026-08-28',
  status: 'completed',
}

const p = project.id
const subjectRows: Omit<Subject, 'archivedAt'>[] = [
  { id: 'history', projectId: p, name: '한능검', goal: '1급', currentLevel: '개념 1회독 중', examDate: '2027-02-13', priority: 1, minimumFrequency: '주 5회', progress: 0.43, color: 'apricot', shape: 'blossom' },
  { id: 'toeic', projectId: p, name: '토익', goal: '800점', currentLevel: '495점', examDate: null, priority: 1, minimumFrequency: '매일', progress: 0.25, color: 'sky', shape: 'scallop' },
  { id: 'computer', projectId: p, name: '컴활', goal: '1급 실기 합격', currentLevel: '실기 준비 중', examDate: null, priority: 2, minimumFrequency: '주 4회', progress: 0.18, color: 'lime', shape: 'clover' },
  { id: 'ncs', projectId: p, name: 'NCS', goal: '공기업 취업 대비', currentLevel: '기초', examDate: null, priority: 3, minimumFrequency: '주 3회', progress: 0.21, color: 'pink', shape: 'pebble' },
  { id: 'coding', projectId: p, name: '코딩테스트', goal: '매일 1문제 이상', currentLevel: '백준 실버 3', examDate: null, priority: 2, minimumFrequency: '매일', note: 'Python으로 풀이', progress: 0.29, color: 'lilac', shape: 'hexagon' },
]
export const subjects: Subject[] = subjectRows.map((s) => ({ ...s, archivedAt: null }))

const task = (id: string, subjectId: string, startTime: string, title: string, scope: string, plannedMinutes: number, studiedMinutes = 0, done = false, materialId?: string): StudyTask =>
  ({ id, subjectId, date: TODAY, startTime, title, scope, plannedMinutes, studiedSeconds: studiedMinutes * 60, done, doneOn: done ? TODAY : null, loggedSeconds: 0, materialId })

const todayTasks: StudyTask[] = [
  task('t1', 'coding', '09:00', 'DFS와 BFS', '백준 1260번', 50, 62, true, 'm-coding'),
  task('t2', 'toeic', '10:10', 'Part 5 관계사', 'RC 기본서 142~158쪽', 70, 65, true, 'm-rc'),
  task('t3', 'history', '13:30', '조선 후기의 정치와 경제', '한국사 강의 28~30강', 90, 38, false, 'm-history-course'),
  task('t4', 'computer', '16:00', '엑셀 실기 모의고사 3회', '실기 문제집 88~101쪽', 60, 0, false, 'm-computer'),
  task('t5', 'toeic', '17:30', 'Part 3 받아쓰기', 'LC 기본서 12일차', 40, 0, false, 'm-lc'),
  task('t6', 'ncs', '20:00', '자료해석 20문제', '수리능력 64~75쪽', 50, 0, false, 'm-ncs'),
]

export const settings: Settings = {
  notifications: { exam: true, schedule: true, missed: false, replan: true },
  restWeekdays: [0],
  restDates: ['2027-02-06'],
}
const isRest = (date: string) => settings.restWeekdays.includes(weekdayOf(date)) || settings.restDates.includes(date)

const EXAM_DATE = '2027-02-13'
const topics: Record<string, string[]> = {
  coding: ['스택과 큐', 'DFS와 BFS', '구현과 문자열', '이분 탐색', '동적 계획법', '정렬'],
  rc: ['Part 5 시제', 'Part 5 관계사', 'Part 6 문맥 파악', 'Part 7 단일 지문', 'Part 7 복수 지문'],
  lc: ['Part 2 질의응답', 'Part 3 받아쓰기', 'Part 4 담화'],
  history: ['고려의 정치', '고려의 문화', '조선 전기의 제도', '조선 후기의 사회', '개항기', '대한제국', '일제 강점기', '현대사'],
  computer: ['엑셀 함수', '엑셀 피벗 테이블', '엑셀 실기 모의고사', '액세스 쿼리', '액세스 폼과 보고서'],
  ncs: ['자료해석 20문제', '의사소통 독해', '문제해결 추론'],
}
type Slot = [topic: string, subjectId: string, materialId: string, scope: string, start: string, minutes: number]
const coding: Slot = ['coding', 'coding', 'm-coding', '백준 실버 2문제', '09:00', 50]
const rc: Slot = ['rc', 'toeic', 'm-rc', 'RC 기본서 16쪽', '10:10', 70]
const lc: Slot = ['lc', 'toeic', 'm-lc', 'LC 기본서 하루 분량', '17:30', 40]
const history: Slot = ['history', 'history', 'm-history-course', '한국사 강의 2강', '13:30', 90]
const computer: Slot = ['computer', 'computer', 'm-computer', '실기 문제집 14쪽', '16:00', 60]
const ncs: Slot = ['ncs', 'ncs', 'm-ncs', '직업기초능력 12쪽', '16:00', 50]
const week: Slot[][] = [
  [],
  [coding, rc, history, computer],
  [coding, rc, history, ncs, lc],
  [coding, rc, history, computer],
  [coding, rc, history, computer, lc],
  [coding, rc, history, ncs, lc],
  [coding, rc],
]

/** 요일별 시간표로 프로젝트 전 기간의 일정을 만든다. 난수를 쓰지 않아 언제나 같은 결과가 나온다. */
function buildTasks(): StudyTask[] {
  const count: Record<string, number> = {}
  return dateRange(project.startDate, project.endDate).flatMap((date): StudyTask[] => {
    if (date === TODAY) return todayTasks
    if (isRest(date) || date === EXAM_DATE) return []
    // 한능검이 끝나면 그 시간에 컴활을 한다.
    const slots = week[weekdayOf(date)]!.filter((s) => !(date > EXAM_DATE && s[0] === 'history'))
    return slots.map(([topic, subjectId, materialId, scope, startTime, plannedMinutes]) => {
      const n = (count[topic] = (count[topic] ?? 0) + 1)
      const list = topics[topic]!
      const done = date < TODAY && (n * 3 + topic.length) % 8 !== 0
      const studied = Math.round(plannedMinutes * (0.82 + ((n * 7) % 5) * 0.08))
      return {
        id: `${date}-${topic}`, subjectId, materialId, date, startTime, plannedMinutes,
        title: list[(n - 1) % list.length]!, scope, done, doneOn: done ? date : null, loggedSeconds: 0, studiedSeconds: done ? studied * 60 : 0,
      }
    })
  })
}
export const tasks = buildTasks()

export const fixedEvents: FixedEvent[] = [
  ...dateRange(project.startDate, project.endDate)
    .filter((d) => weekdayOf(d) === 6 && d !== EXAM_DATE)
    .map((date) => ({ id: `work-${date}`, title: '아르바이트', date, startTime: '13:00', endTime: '18:00', repeatId: 'work' })),
  { id: 'exam-history', title: '한능검 시험', date: EXAM_DATE, startTime: '10:00', endTime: '11:40', repeatId: null },
]

/** [제목, 범위] 목록에서 앞쪽 doneCount개를 완료로 표시한다. */
const toc = (doneCount: number, rows: [string, string][]): MaterialSection[] =>
  rows.map(([title, range], i) => ({ id: String(i), title, range, done: i < doneCount }))

const materialRows: Omit<Material, 'content'>[] = [
  { id: 'm-rc', subjectId: 'toeic', kind: 'textbook', title: '토익 RC 기본서', source: '교재', unit: '쪽', total: 520, completed: 158, sections: toc(3, [['문장의 구조', '12~58쪽'], ['동사와 준동사', '59~110쪽'], ['접속사와 관계사', '111~158쪽'], ['비교와 도치', '159~204쪽'], ['Part 6 문맥 파악', '205~288쪽'], ['Part 7 단일 지문', '289~410쪽'], ['Part 7 복수 지문', '411~520쪽']]) },
  { id: 'm-lc', subjectId: 'toeic', kind: 'textbook', title: '토익 LC 기본서', source: '교재', unit: '일차', total: 40, completed: 11, sections: toc(2, [['Part 1 사진 묘사', '1~4일차'], ['Part 2 질의응답', '5~11일차'], ['Part 3 대화', '12~26일차'], ['Part 4 담화', '27~40일차']]) },
  { id: 'm-voca', subjectId: 'toeic', kind: 'custom', title: '틀린 단어 모음', source: '직접 만든 자료', unit: '단어', total: 300, completed: 96, sections: toc(1, [['1월 첫째 주', '1~96번'], ['1월 둘째 주', '97~190번'], ['1월 셋째 주', '191~300번']]) },
  { id: 'm-history', subjectId: 'history', kind: 'textbook', title: '한국사 심화 개념서', source: '교재', unit: '쪽', total: 420, completed: 196, sections: toc(4, [['선사와 고조선', '10~42쪽'], ['삼국과 남북국', '43~98쪽'], ['고려', '99~152쪽'], ['조선 전기', '153~196쪽'], ['조선 후기', '197~250쪽'], ['개항기와 대한제국', '251~312쪽'], ['일제 강점기와 현대', '313~420쪽']]) },
  { id: 'm-history-course', subjectId: 'history', kind: 'youtube', title: '한국사 심화 전 범위 강의', source: '유튜브 재생목록', unit: '강', total: 60, completed: 27, sections: toc(3, [['고대', '1~10강'], ['고려', '11~19강'], ['조선 전기', '20~27강'], ['조선 후기', '28~36강'], ['근대', '37~48강'], ['현대', '49~60강']]) },
  { id: 'm-computer', subjectId: 'computer', kind: 'workbook', title: '컴활 1급 실기 문제집', source: '문제집', unit: '쪽', total: 380, completed: 87, sections: toc(1, [['엑셀 기본 작업', '10~87쪽'], ['엑셀 모의고사', '88~190쪽'], ['액세스 기본 작업', '191~270쪽'], ['액세스 모의고사', '271~380쪽']]) },
  { id: 'm-access', subjectId: 'computer', kind: 'course', title: '액세스 실기 집중반', source: '인터넷 강의', unit: '강', total: 32, completed: 4, sections: toc(0, [['테이블과 쿼리', '1~10강'], ['폼과 보고서', '11~22강'], ['프로시저', '23~32강']]) },
  { id: 'm-ncs', subjectId: 'ncs', kind: 'workbook', title: 'NCS 직업기초능력', source: '문제집', unit: '쪽', total: 460, completed: 63, sections: toc(1, [['의사소통능력', '8~63쪽'], ['수리능력', '64~168쪽'], ['문제해결능력', '169~290쪽'], ['자원관리능력', '291~460쪽']]) },
  { id: 'm-coding', subjectId: 'coding', kind: 'coding', title: '백준 실버 문제', source: '코딩테스트', unit: '문제', total: 56, completed: 16, sections: toc(2, [['구현과 문자열', '8문제'], ['스택과 큐', '7문제'], ['그래프 탐색', '12문제'], ['이분 탐색', '10문제'], ['동적 계획법', '19문제']]) },
]
/** 제목이 가상이라 실제 파일이나 영상은 연결하지 않는다. */
export const materials: Material[] = materialRows.map((m) => ({ ...m, content: null }))
