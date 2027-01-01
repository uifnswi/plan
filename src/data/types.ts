/** 화면과 백엔드가 공유하는 도메인 타입. 날짜는 'YYYY-MM-DD', 시각은 'HH:mm', 시간 길이는 초/분 단위 정수. */
export type SubjectId = string
export type ColorToken = 'sky' | 'lime' | 'butter' | 'pink' | 'lilac' | 'apricot'
export type ShapeKind = 'scallop' | 'blossom' | 'clover' | 'pebble' | 'hexagon'

export interface Project {
  id: string
  name: string
  startDate: string
  endDate: string
  /** completed는 끝내고 보관한 프로젝트. 새 일정, 자동 재조정, 알림에서 빠진다. */
  status: 'active' | 'completed'
  availableMinutes?: number[] | null
  autoReplan?: boolean
  dailyProblemMinimum?: number
}

export interface Subject {
  id: SubjectId
  projectId: string
  name: string
  goal: string
  currentLevel: string
  /** 아직 정하지 않았으면 null */
  examDate: string | null
  priority: 1 | 2 | 3
  minimumFrequency: string
  note?: string
  /** 전체 분량 대비 끝낸 비율 0~1 */
  progress: number
  /** 보관한 시각. 보관하지 않았으면 null */
  archivedAt: string | null
  color: ColorToken
  shape: ShapeKind
}

export interface StudyTask {
  id: string
  subjectId: SubjectId
  materialId?: string
  sectionId?: string
  date: string
  startTime: string
  title: string
  scope: string
  plannedMinutes: number
  /** 타이머로 잰 시간. 일정 날짜의 공부로 센다. */
  studiedSeconds: number
  done: boolean
  /** 실제로 끝낸 날. 일정 날짜보다 늦거나 이를 수 있다. 끝내지 않았으면 null */
  doneOn: string | null
  /** 끝내면서 직접 적은 시간. doneOn의 공부로 센다. */
  loggedSeconds: number
  locked?: boolean
}

/** 지운 일정에 남아 있던 공부 시간. 계획으로는 세지 않고 공부한 시간으로만 센다. */
export interface KeptRecord extends Pick<StudyTask, 'id' | 'subjectId' | 'title' | 'scope' | 'date' | 'startTime' | 'plannedMinutes' | 'studiedSeconds' | 'loggedSeconds' | 'done' | 'doneOn'> {
  sessions: { id: string; kind: 'study' | 'break'; startedAt: string; endedAt: string; creditedSeconds: number | null }[]
  deletedAt: string
}

export type MaterialKind = 'textbook' | 'workbook' | 'youtube' | 'course' | 'coding' | 'custom'

export interface MaterialSection {
  id: string
  title: string
  range: string
  done: boolean
  durationSeconds?: number
  /** 이 강의만 여는 주소 */
  url?: string
  /** 유튜브 영상 ID. 앱 안의 플레이어가 쓴다. */
  videoId?: string
}

/** 앱에서 열어 볼 내용. 파일의 본문은 getMaterialFile로 따로 받는다. */
export type MaterialContent =
  | {
      type: 'file'; name: string; mimeType: string; size?: number
      /** 서버 저장 경로. 파일을 바꾸면 경로도 바뀐다. */
      path?: string
      /** 서버에 올리지 않고 한 기기에만 둔 파일의 식별자 */
      local?: string
      /** PDF에서 읽은 실제 쪽수 */
      pages?: number
    }
  | { type: 'link'; url: string }

export interface Material {
  id: string
  subjectId: SubjectId
  kind: MaterialKind
  title: string
  source: string
  /** 분량의 단위. 예: 쪽, 강, 문제 */
  unit: string
  total: number
  completed: number
  sections: MaterialSection[]
  completedByTask?: string[]
  content: MaterialContent | null
}

export type AiConnectionStatus = 'unavailable' | 'disconnected' | 'connected'
export interface AiConnection {
  provider: 'chatgpt'
  status: AiConnectionStatus
}

/** 공부가 아닌 고정 일정. 이 시간에는 계획을 넣지 않는다. */
export interface FixedEvent {
  id: string
  title: string
  date: string
  startTime: string
  endTime: string
  /** 매주 반복으로 함께 만든 일정끼리 같은 값. 한 번뿐이면 null */
  repeatId: string | null
}

export type NewTask = Omit<StudyTask, 'id' | 'studiedSeconds' | 'done' | 'doneOn' | 'loggedSeconds'>
export type TaskPatch = Partial<NewTask & Pick<StudyTask, 'done' | 'doneOn' | 'loggedSeconds'>>
export type NewFixedEvent = Omit<FixedEvent, 'id' | 'repeatId'>
export type NewProject = Pick<Project, 'name' | 'startDate' | 'endDate' | 'availableMinutes' | 'autoReplan' | 'dailyProblemMinimum'>

export interface BaekjoonProblem {
  number: number
  title: string
  difficulty: string
  category: string
  url: string
  solvedOn: string | null
}
export type NewSubject = Omit<Subject, 'id' | 'projectId' | 'progress' | 'archivedAt'>
export type NewMaterial = Omit<Material, 'id' | 'completedByTask'>

export interface Settings {
  notifications: { exam: boolean; schedule: boolean; missed: boolean; replan: boolean }
  /** 매주 쉬는 요일. 일요일 0 ~ 토요일 6. 일곱 요일을 모두 넣을 수는 없다. */
  restWeekdays: number[]
  /** 요일과 상관없이 쉬는 날짜 */
  restDates: string[]
}

export interface Account { id?: string; name: string; email: string }

export type ReportRange = 'day' | 'week' | 'month'
export interface TimePair { plannedMinutes: number; studiedMinutes: number }
export interface Report {
  from: string
  to: string
  buckets: ({ label: string; isNow: boolean } & TimePair)[]
  bySubject: ({ subjectId: SubjectId } & TimePair)[]
  /** 기간 시작부터 오늘까지. 아직 오지 않은 날의 계획은 넣지 않는다. */
  soFar: TimePair & { taskCount: number; doneCount: number }
  /** 바로 앞 기간의 같은 시점까지 공부한 시간 */
  previousStudiedMinutes: number
  streakDays: number
  recentDays: ({ date: string; rest: boolean } & TimePair)[]
}

/** 한 과목이 한 주(월요일~일요일)에 공부한 날과 최소 학습 빈도 */
export interface WeeklyFrequency {
  subjectId: SubjectId
  /** 매일 공부하기. 쉬는 날은 target과 count에 넣지 않는다. */
  daily: boolean
  /** 이번 주에 공부할 날 수. 목표를 정하지 않았으면 null */
  target: number | null
  count: number
  days: { date: string; studied: boolean; rest: boolean }[]
}

/** 영구 삭제로 함께 사라지는 것 */
export interface DeletionScope {
  subjects: number
  tasks: number
  /** 지운 일정에 남은 기록도 더한 공부 시간 */
  studiedSeconds: number
  materials: number
  files: number
  /** 백준 문제는 프로젝트에 딸려 있어 과목만 지우면 0 */
  problems: number
}

export interface TaskSlot { date: string; startTime: string; plannedMinutes: number }
export interface PlanChange {
  id: string
  subjectId: SubjectId
  title: string
  scope: string
  /** 새로 넣는 일정이면 null */
  before: TaskSlot | null
  after: TaskSlot
  /** 기존 일정을 옮길 때 */
  taskId?: string
}
export interface PlanProposal {
  id: string
  request: string
  summary: string
  changes: PlanChange[]
  /** example: 정해진 규칙으로 만든 예시. 화면에 AI의 답이 아니라고 밝힌다. */
  source: 'ai' | 'example' | 'import'
}
export interface PlanHistoryItem {
  id: string
  date: string
  request: string
  changeCount: number
  result: 'approved' | 'rejected'
  source: PlanProposal['source']
  canRestore?: boolean
}
