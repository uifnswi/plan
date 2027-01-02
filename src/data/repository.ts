import type { ExportSource } from './exportData'
import type { StorageUsage } from './fileRules'
import type { SendPlace, ViewingPlace } from './places'
import type { EventChange, EventTarget, RepeatGuards, TaskChange, TaskTarget } from './repeats'
import type {
  Account, AiChat, AiChatMessage, AiConnection, AiPlan, AiPlanReason, AiPlanRequest, AiPlanStatus, BaekjoonProblem, CodingSettings, DeletionScope, FixedEvent, KeptRecord, Material, NewFixedEvent, NewMaterial, NewProject, NewSubject, NewTask, PlanHistoryItem, ExternalSolve, ProblemLink, SolvedAccount, SolvedReason, SolvedSync,
  PlanProposal, ProblemAssignment, ProblemAttempt, ProblemQuery, ProblemResult, ProblemSearch, Project, Report, ReportPeriod, Settings, StudyTask, Subject, TaskPatch, WeeklyFrequency,
} from './types'

export interface DownloadOptions { onProgress?: (ratio: number) => void; signal?: AbortSignal }
export interface UploadOptions extends DownloadOptions {
  /** 서버에 올리지 않고 이 기기에만 둔다. */
  deviceOnly?: boolean
  /** PDF의 실제 쪽수 */
  pages?: number
}

/** 화면이 데이터에 닿는 유일한 통로. 백엔드가 준비되면 이 인터페이스의 구현만 교체한다. */
export interface PlannerRepository {
  /** 사용자 시간대 기준 오늘. mock은 예시 기간 안의 날짜로 고정한다. */
  getToday(): Promise<string>

  listProjects(): Promise<Project[]>
  getCurrentProject(): Promise<Project>
  setCurrentProject(id: string): Promise<Project>
  createProject(input: NewProject): Promise<Project>
  /** status를 completed로 바꾸면 보관한다. 재던 타이머는 멈추고 기록은 모두 남는다. */
  updateProject(id: string, patch: Partial<NewProject & Pick<Project, 'status'>>): Promise<Project>
  /** 과목, 일정, 자료도 함께 지운다. 지금 프로젝트를 지우면 다른 프로젝트가 현재가 된다. 마지막 하나는 지울 수 없다. */
  deleteProject(id: string): Promise<void>
  /** 프로젝트를, subjectId가 있으면 그 과목만 영구 삭제할 때 사라지는 것 */
  getDeletionScope(projectId: string, subjectId?: string): Promise<DeletionScope>

  /** 보관한 과목도 함께 준다. 일정과 자료 목록도 마찬가지다. */
  listSubjects(projectId: string): Promise<Subject[]>
  createSubject(projectId: string, input: NewSubject): Promise<Subject>
  updateSubject(id: string, patch: Partial<NewSubject & Pick<Subject, 'archivedAt'>>): Promise<Subject>
  /** 이 과목의 일정과 자료도 함께 지운다. */
  deleteSubject(id: string): Promise<void>

  /** from과 to를 모두 포함한다. */
  listTasks(projectId: string, from: string, to: string): Promise<StudyTask[]>
  createTask(input: NewTask): Promise<StudyTask>
  /** done을 바꿀 때는 doneOn과 loggedSeconds도 함께 보낸다. */
  updateTask(id: string, patch: TaskPatch): Promise<StudyTask>
  /** 공부한 시간과 타이머 기록은 listKeptRecords에 남긴다. */
  deleteTask(id: string): Promise<void>
  listKeptRecords(projectId: string): Promise<KeptRecord[]>
  /** 같은 내용의 일정을 날짜마다 만들어 한 묶음으로 저장한다. 하루라도 넣을 수 없으면 하나도 만들지 않는다. */
  createRepeatedTasks(projectId: string, input: NewTask, dates: string[]): Promise<void>
  /** 반복 묶음에서 일정 값만으로는 알 수 없는 보호 대상 */
  getRepeatGuards(projectId: string, repeatId: string): Promise<RepeatGuards>
  /** 미리 본 일정을 한 번에 바꾸고, change가 null이면 지운다. 미리 본 뒤에 달라졌거나 넣을 수 없으면 하나도 바꾸지 않는다. */
  changeRepeatedTasks(projectId: string, targets: TaskTarget[], change: TaskChange | null): Promise<void>
  addStudyTime(taskId: string, seconds: number): Promise<StudyTask>
  listFixedEvents(from: string, to: string): Promise<FixedEvent[]>
  /** 날짜가 여럿이면 한 묶음으로 저장한다. */
  createFixedEvents(input: NewFixedEvent, dates: string[]): Promise<void>
  updateFixedEvent(id: string, patch: Partial<NewFixedEvent>): Promise<FixedEvent>
  deleteFixedEvent(id: string): Promise<void>
  /** changeRepeatedTasks와 같다. 겹치는 시간은 막지 않는다. */
  changeRepeatedEvents(targets: EventTarget[], change: EventChange | null): Promise<void>

  listMaterials(projectId: string): Promise<Material[]>
  createMaterial(input: NewMaterial): Promise<Material>
  /** content를 링크나 null로 바꾸면 전에 넣은 파일은 지운다. */
  updateMaterial(id: string, patch: Partial<NewMaterial>): Promise<Material>
  /** 목차 항목의 완료 표시만 바꾼다. 다른 항목은 저장된 최신 값을 지킨다. */
  setSectionsDone(id: string, sectionIds: string[], done: boolean): Promise<Material>
  /** 연결된 일정은 남기고 연결만 끊는다. */
  deleteMaterial(id: string): Promise<void>
  /** 전에 넣은 파일이 있으면 바꾼다. */
  setMaterialFile(id: string, file: File, options?: UploadOptions): Promise<Material>
  getMaterialFile(material: Pick<Material, 'id' | 'content'>, options?: DownloadOptions): Promise<Blob>
  /** PDF에서 읽은 쪽수를 파일 정보에 적는다. 그사이 파일이 바뀌었으면 적지 않는다. */
  recordPdfPages(material: Pick<Material, 'id' | 'content'>, pages: number): Promise<void>
  /** 이 자료에서 마지막으로 보던 곳. 진도와는 별개다. */
  listPlaces(materialId: string): Promise<ViewingPlace[]>
  /** 저장된 것보다 먼저 본 기록이면 무시한다. */
  savePlace: SendPlace
  /** 서버 전체의 파일 용량. 알 수 없으면 null */
  getStorageUsage(): Promise<StorageUsage | null>

  listProblems(projectId: string): Promise<BaekjoonProblem[]>
  /** number를 주면 이미 있는 문제를 고친다. */
  saveProblem(projectId: string, data: Partial<Pick<BaekjoonProblem, 'number' | 'title' | 'difficulty' | 'category' | 'solvedOn'>>, number?: number): Promise<void>
  /** 풀이 기록도 함께 지운다. 연결된 일정은 남긴다. */
  deleteProblem(projectId: string, number: number): Promise<void>
  /** 모든 프로젝트에 있거나 solved.ac에서 푼 문제 번호. 추천에서 뺀다. */
  listKnownProblems(): Promise<number[]>
  listAttempts(projectId: string): Promise<ProblemAttempt[]>
  /** 아직 정하지 않았으면 null */
  getCodingSettings(projectId: string): Promise<CodingSettings | null>
  saveCodingSettings(projectId: string, settings: Omit<CodingSettings, 'levelSetAt'>, dailyGoal: number): Promise<void>
  /** solved.ac에서 조건에 맞는 문제를 찾는다. 조회하지 못하면 전에 저장한 문제를 준다. */
  findProblems(queries: ProblemQuery[]): Promise<ProblemSearch>
  /** 백준이 아닌 문제의 원본 주소를 찾는다. 찾지 못한 것은 빠진다. */
  findProblemLinks(solvedIds: number[]): Promise<ProblemLink[]>
  /** 연결하지 않았으면 null */
  getSolvedAccount(): Promise<SolvedAccount | null>
  listExternalSolves(): Promise<ExternalSolve[]>
  /** solved.ac의 동의 화면 주소를 받는다. 돌아오면 finishSolvedConnect로 마친다. */
  startSolvedConnect(redirectUri: string, autoSync: boolean): Promise<{ reason: SolvedReason | null; url?: string }>
  finishSolvedConnect(code: string, state: string): Promise<{ reason: SolvedReason | null }>
  /** more가 true이면 이어서 다시 부른다. */
  syncSolved(): Promise<SolvedSync>
  setSolvedAutoSync(on: boolean): Promise<void>
  /** solved.ac에서 받은 것과 토큰을 지운다. 일정, 직접 적은 기록, 공부 시간은 남는다. revoked가 false이면 solved.ac 쪽 연결은 끊지 못했다. */
  disconnectSolved(): Promise<{ revoked: boolean }>
  /** 문제와 일정을 함께 만든다. 하나라도 넣을 수 없으면 하나도 만들지 않는다. */
  assignProblems(projectId: string, entries: ProblemAssignment[]): Promise<void>
  /** 풀이 결과를 남기고 연결된 일정을 끝낸다. 이미 있는 푼 날짜는 바꾸지 않는다. */
  recordProblemResult(projectId: string, number: number, result: ProblemResult, triedOn: string, loggedSeconds: number): Promise<void>
  /** 이 기록이 정한 푼 날짜만 되돌린다. 일정과 공부 시간은 남는다. */
  removeProblemResult(projectId: string, attemptId: string): Promise<void>

  getReport(projectId: string, period: ReportPeriod): Promise<Report>
  /** 이번 주에 과목마다 최소 학습 빈도를 얼마나 채웠는지. 보관한 과목은 빼고, 보관한 프로젝트면 빈 목록이다. */
  getWeeklyFrequency(projectId: string): Promise<WeeklyFrequency[]>
  /** 내보낼 데이터. 모든 프로젝트를 읽고, 계정과 인증 정보는 넣지 않는다. */
  getExportSource(): Promise<ExportSource>

  getSettings(): Promise<Settings>
  updateSettings(patch: Partial<Settings>): Promise<Settings>

  getAiConnection(): Promise<AiConnection>
  /** AI 연결 없이 보여 줄 수 있는 예시 요청. 실제 서비스에서는 빈 목록이어도 된다. */
  listExampleRequests(): Promise<string[]>
  requestProposal(projectId: string, request: string): Promise<PlanProposal>
  /** 승인해야만 일정이 바뀐다. */
  resolveProposal(proposalId: string, approved: boolean): Promise<PlanHistoryItem>
  listPlanHistory(): Promise<PlanHistoryItem[]>

  /** Cloudflare Workers AI로 계획을 만들 수 있는지. ChatGPT 연결과는 별개다. */
  getAiPlanStatus(): Promise<AiPlanStatus>
  /** 미리보기만 만든다. 일정은 바뀌지 않는다. */
  createAiPlan(projectId: string, request: AiPlanRequest): Promise<{ reason: AiPlanReason | null; plan?: AiPlan; used?: number }>
  /** 서버가 다시 검사한 다음 모두 더한다. 하나라도 넣을 수 없으면 하나도 넣지 않고, 기존 일정은 건드리지 않는다. */
  saveAiPlan(projectId: string, request: AiPlanRequest, entries: NewTask[]): Promise<{ reason: AiPlanReason | null }>

  /** 최근에 쓴 대화부터 */
  listChats(projectId: string): Promise<AiChat[]>
  listChatMessages(chatId: string): Promise<AiChatMessage[]>
  /** 대화만 지운다. 승인한 일정과 바꾼 기록은 남는다. */
  deleteChat(chatId: string): Promise<void>
  /** chatId가 없으면 새 대화를 시작한다. 답이나 변경안을 저장할 뿐 일정은 바뀌지 않는다. */
  sendChat(projectId: string, input: { text: string; chatId: string | null }): Promise<{ reason: AiPlanReason | null; chatId?: string; used?: number }>
  /** 미리 본 뒤에 무엇이든 바뀌었으면 하나도 바꾸지 않고 changed를 돌려준다. */
  applyPlanChange(messageId: string, today: string): Promise<{ reason: AiPlanReason | null }>
  dismissPlanChange(messageId: string): Promise<void>
  /** 같은 요청을 지금 일정으로 다시 계산한다. AI를 부르지 않는다. */
  recalculatePlanChange(messageId: string, weight?: { index: number; percent: number }): Promise<{ reason: AiPlanReason | null }>
  /** 승인한 뒤에 공부했거나 다시 고친 일정이 있으면 되돌리지 않고 changed를 돌려준다. */
  undoPlanChange(historyId: string): Promise<{ reason: AiPlanReason | null }>
}

/** 서비스 로그인. Google 계정만 쓴다. ChatGPT 연결과는 별개다. */
export interface AuthRepository {
  getAccount(): Promise<Account | null>
  /** chooseAccount면 로그인된 Google 계정을 바로 쓰지 않고 고르게 한다. */
  signInWithGoogle(options?: { chooseAccount?: boolean }): Promise<void>
  signOut(): Promise<void>
}

/** 기능이 아직 서버에 연결되지 않았을 때 */
export class NotConnectedError extends Error {}
