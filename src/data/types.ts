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
  /** 날짜마다 따로 정한 하루 한도(분). AI 매니저에서 승인하면 생긴다. */
  dayLimits?: Record<string, number>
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
  /** 반복으로 함께 만든 일정끼리 같은 값. 한 번뿐이거나 묶음을 저장하기 전에 만들었으면 null */
  repeatId?: string | null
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

export type NewTask = Omit<StudyTask, 'id' | 'studiedSeconds' | 'done' | 'doneOn' | 'loggedSeconds' | 'repeatId'>
export type TaskPatch = Partial<NewTask & Pick<StudyTask, 'done' | 'doneOn' | 'loggedSeconds'>>
export type NewFixedEvent = Omit<FixedEvent, 'id' | 'repeatId'>
export type NewProject = Pick<Project, 'name' | 'startDate' | 'endDate' | 'availableMinutes' | 'autoReplan' | 'dailyProblemMinimum'>

/** 코딩테스트 문제. 처음에는 백준 문제만 있었다. */
export interface BaekjoonProblem {
  /** 백준 번호. 백준에 없는 문제는 10억에 solved.ac 번호를 더한 값이다. */
  number: number
  solvedId?: number | null
  /** 백준이 아닌 사이트의 이름과 번호. 예: "정올 1234" */
  label?: string | null
  /** 백준이 아닌 사이트의 원본 주소 */
  link?: string | null
  title: string
  difficulty: string
  category: string
  url: string
  solvedOn: string | null
  /** solved.ac 난이도. 1은 브론즈 V, 30은 루비 I. 직접 적은 문제는 null */
  level?: number | null
  /** solved.ac 유형의 이름표. 직접 적은 문제는 비어 있다. */
  tags?: string[]
  /** 추천해서 배정한 문제의 종류. 직접 적었으면 null */
  kind?: ProblemKind | null
  /** 처음 배정한 날짜. 일정을 옮겨도 바뀌지 않는다. */
  assignedFor?: string | null
  /** 연결된 일정. 일정을 지우면 null */
  taskId?: string | null
  /** 푼 날짜를 solved.ac에서 불러왔다. */
  solvedSynced?: boolean
}
/** 연결한 solved.ac 계정 */
export interface SolvedAccount {
  handle: string
  /** 0은 티어 없음, 1은 브론즈 V, 31은 마스터 */
  tier: number | null
  /** 티어가 지금 값으로 바뀐 것을 안 시각 */
  tierAt: string
  rating: number | null
  solvedCount: number | null
  /** 유형 이름표마다 solved.ac에서 푼 문제 수 */
  tagSolved: Record<string, number>
  /** 끝까지 불러온 마지막 시각. 아직 없으면 null */
  syncedAt: string | null
  autoSync: boolean
  /** 처음 연결한 날. 그 전에 밖에서 푼 문제는 지난 목표 달성에 세지 않는다. */
  startedOn: string
}
/** solved.ac에서 불러온 풀이. 날짜는 한국 시간이다. */
export interface ExternalSolve {
  problemId: number
  subId: string
  number: number | null
  title: string
  label: string | null
  link: string | null
  level: number
  /** solved.ac가 푼 날짜를 주지 않았으면 null */
  solvedOn: string | null
}
/** not_connected부터는 계정 연결에서만 나온다. ended는 연결이 끝나 지워졌다는 뜻이다. */
export type SolvedReason = NonNullable<ProblemSearch['reason']> | 'not_connected' | 'ended' | 'scope' | 'invalid_state'
/** events는 날짜가 있는 풀이 기록의 수, listed는 푼 문제 목록의 수. 목록을 읽지 못했으면 null */
export interface SolvedSync { reason: SolvedReason | null; more?: boolean; completed?: number; events?: number; listed?: number | null }
export interface ProblemLink { solvedId: number; label: string; link: string }
/** 복습, 적정, 도전 */
export type ProblemKind = 'review' | 'fit' | 'stretch'
/** 혼자 해결, 힌트 참고, 해설 참고, 해결 실패 */
export type ProblemResult = 'alone' | 'hint' | 'solution' | 'failed'
export interface ProblemAttempt {
  id: string
  number: number
  result: ProblemResult
  triedOn: string
  createdAt: string
}
/** 프로젝트마다 하나. 하루 목표 문제 수는 Project.dailyProblemMinimum에 있다. */
export interface CodingSettings {
  /** 일정을 넣을 과목 */
  subjectId: SubjectId | null
  language: string
  /** 잘 모르면 null */
  currentLevel: number | null
  /** solved.ac를 연결했으면 그 티어를 현재 실력으로 쓴다. */
  useTier: boolean
  targetLevel: number
  mode: 'auto' | 'weak' | 'pick'
  /** mode가 pick일 때 고른 유형 */
  tags: string[]
  /** 한 문제에 쓸 시간(분) */
  minutes: number
  startTime: string
  /** 현재 실력을 정한 시각. 저장소가 정한다. */
  levelSetAt: string
}
export interface ProblemQuery { tag: string; low: number; high: number; page: number }
export interface FoundProblem { number: number; solvedId: number | null; label: string | null; link: string | null; title: string; level: number; tags: string[] }
export interface ProblemPool extends ProblemQuery {
  problems: FoundProblem[]
  /** 지금 조회하지 못해 전에 저장한 문제를 준다. */
  stale: boolean
  savedAt: string | null
  /** 이번에 받은 문제 수와 그중 이미 푼 문제 수 */
  received?: number
  solved?: number
}
export interface ProblemSearch {
  pools: ProblemPool[]
  /** 조회하지 못한 이유. 모두 조회했으면 null */
  reason: 'key_required' | 'key_invalid' | 'busy' | 'unavailable' | 'rejected' | null
}
/** 일정과 함께 저장할 문제 */
export interface ProblemAssignment extends FoundProblem {
  difficulty: string
  category: string
  kind: ProblemKind
  subjectId: SubjectId
  date: string
  startTime: string
  plannedMinutes: number
  scope: string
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

/** 과목이나 프로젝트를 보관했던 기간. projectId와 subjectId 가운데 하나만 있다. */
export interface ArchivePeriod {
  id: string
  projectId: string | null
  subjectId: SubjectId | null
  /** 보관한 시각. 이력을 저장하기 전에 보관해서 모르면 null이고, 그때는 recordedAt부터 보관 중이었다는 것만 안다. */
  startedAt: string | null
  /** 다시 활성화한 시각. 아직 보관 중이면 null */
  endedAt: string | null
  recordedAt: string
}
/** 자동 재조정이나 승인한 변경이 옮기기 전의 날짜와 시각. minutes는 계획 시간도 바꿨을 때를 위한 옮기기 전의 값 */
export interface PlanMove { id: string; date: string; time: string; minutes?: number }

export type ReportRange = 'day' | 'week' | 'month' | 'custom'
/** from과 to를 모두 포함한다. */
export interface ReportPeriod { range: ReportRange; from: string; to: string }
export interface TimePair { plannedMinutes: number; studiedMinutes: number }
export interface Report extends ReportPeriod {
  /** 집계한 마지막 날. 기간이 아직 끝나지 않았으면 오늘 */
  until: string
  /** 오늘이 들어 있는 기간 */
  isNow: boolean
  /** 막대 하나의 길이. part는 오전, 오후, 저녁 */
  step: 'part' | 'day' | 'week' | 'month'
  buckets: ({ label: string; name: string; isNow: boolean } & TimePair)[]
  bySubject: ({ subjectId: SubjectId } & TimePair)[]
  /** 기간 시작부터 until까지. 아직 오지 않은 날의 계획은 넣지 않는다. */
  soFar: TimePair & { taskCount: number; doneCount: number }
  /** 바로 앞 기간에 공부한 시간. 기간이 아직 끝나지 않았으면 같은 시점까지 */
  previousStudiedMinutes: number
  /** until까지 이어서 공부한 날 */
  streakDays: number
  /** until까지 14일 */
  recentDays: ({ date: string; rest: boolean } & TimePair)[]
  frequency: {
    subjectId: SubjectId
    /** 기간 안에서 공부한 날 수 */
    studiedDays: number
    /** 일간과 주간에서 그날이 들어 있는 한 주 */
    week: WeeklyFrequency | null
    /** 기간 안에 온전히 들어 있고 이미 끝난 주 가운데 목표와 비교할 수 있는 주와 채운 주 */
    weeks: { total: number; met: number }
  }[]
  /** 이 기간과 겹치는 보관 기간. subjectId가 null이면 프로젝트 전체, to가 null이면 아직 보관 중이다. */
  archives: { subjectId: SubjectId | null; from: string; to: string | null; startKnown: boolean }[]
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
  /** 대화에서 승인한 변경. 되돌릴 때 쓴다. */
  messageId?: string
  canUndo?: boolean
}

/** Workers AI로 계획을 만들 수 없는 이유. no_server는 예시 모드처럼 부를 서버가 없다는 뜻이다. */
export type AiPlanReason =
  | 'no_server' | 'key_required' | 'key_invalid' | 'limit' | 'running' | 'busy' | 'timeout' | 'unavailable'
  | 'nothing' | 'no_room' | 'bad_answer' | 'changed' | 'outdated'
export interface AiPlanStatus {
  reason: AiPlanReason | null
  /** 오늘 무료 한도에서 쓴 비율 0~1 */
  used: number
}
export interface AiPlanRequest { today: string; from: string; dailyMinutes: number; startTime: string }
export interface AiPlan {
  entries: NewTask[]
  /** 서버가 계산한 결과로 쓴 설명 */
  summary: string
  reasons: { subjectId: SubjectId; text: string }[]
  /** AI가 쓴 공부 방법. 숫자나 결과를 말하는 문장은 서버가 뺐다. */
  advice: string[]
  /** 기간 안에 넣지 못한 분량 */
  leftovers: { materialId: string; amount: string }[]
  /** 최소 학습 빈도를 채우지 못하는 주의 수 */
  lowFrequency: { subjectId: SubjectId; weeks: number }[]
  /** 백준 하루 목표를 다 넣지 못한 날의 수 */
  shortProblemDays: number
  /** 하루 목표는 있는데 문제를 넣을 과목을 정하지 않았다. */
  noCodingSubject: boolean
  /** 과목마다 목표일(시험 전날 또는 계획의 마지막 날)까지 끝낼 수 있는지 서버가 잰 값 */
  goals: { subjectId: SubjectId; examDate: string | null; until: string; shortMinutes: number; extraPerDay: number; prepMinutes: number | null; /** 시험이 계획보다 늦을 때, 계획이 끝난 뒤에 이어서 할 시간. 아니면 null */ laterMinutes: number | null }[]
  /** 최근 4주에 실제로 공부한 하루 평균보다 계획이 훨씬 많을 때만 있다. */
  heavy: { actualMinutes: number; plannedMinutes: number } | null
}

/** AI 매니저와 나눈 대화. 프로젝트마다 따로 저장한다. */
export interface AiChat {
  id: string
  title: string
  updatedAt: string
  /** 다음 말에도 반영하려고 기억하는 사정 */
  memory: string[]
}
export type GoalField = 'goal' | 'currentLevel' | 'note' | 'priority' | 'minimumFrequency' | 'examDate'
export interface TaskPlace extends TaskSlot { scope: string }
export interface AiTaskChange {
  kind: 'move' | 'resize' | 'add' | 'remove'
  taskId: string
  subjectId: SubjectId
  title: string
  before: TaskPlace | null
  after: TaskPlace | null
  why: string
}
/** 서버가 계산한 변경안. 승인하기 전에는 아무것도 바뀌지 않는다. */
export interface AiChange {
  kind: 'change'
  /** 계산한 날. 날이 바뀌면 다시 계산해야 한다. */
  today: string
  label: string
  /** 서버가 읽은 요청. 비중의 비율만 화면에서 바꿀 수 있다. */
  ops: { op: string; subjectId?: SubjectId; percent?: number; assumed?: boolean; others?: boolean }[]
  /** once: 이번 일정만, lasting: 과목의 목표 설정도 바뀐다. */
  scope: 'once' | 'lasting'
  changes: AiTaskChange[]
  subjects: { subjectId: SubjectId; field: GoalField; before: string | number | null; after: string | number | null }[]
  restDates: { add: string[]; remove: string[] }
  dayLimits: { date: string; before: number | null; after: number | null }[]
  days: { date: string; before: number; after: number; limit: number }[]
  minutes: { subjectId: SubjectId; before: number; after: number }[]
  notes: string[]
}
/** 지금 속도로 남은 분량을 끝낼 수 있는지 기록으로 잰 값 */
export interface AiForecast {
  subjectId: SubjectId
  until: string
  basis: 'exam' | 'project'
  neededMinutes: number
  measured: boolean
  /** 이 값을 계산하기 전에 저장한 대화에는 없다. */
  availableMinutes?: number
  expectedMinutes: number | null
  verdict: 'enough' | 'short' | 'unknown' | 'passed'
}
export interface AiChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  detail: AiChange | { kind: 'forecast'; rows: AiForecast[] } | { kind: 'full_plan' | 'advice' | 'question' | 'note' } | { kind: 'undo'; revisionId: string; label: string } | null
  /** 변경안에만 있다. */
  status: 'pending' | 'applied' | 'dismissed' | 'replaced' | 'undone' | null
}
