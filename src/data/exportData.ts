/** 내보낼 파일의 내용과 규칙. 화면과 저장소가 함께 쓴다. 적어 둔 항목만 넣고, 계정과 인증 정보는 넣지 않는다. */
import { doneIds, progressOf } from './progress.ts'
import type { ArchivePeriod, BaekjoonProblem, CodingSettings, ExternalSolve, FixedEvent, KeptRecord, Material, MaterialContent, ProblemAttempt, Project, Settings, StudyTask, Subject } from './types'

export interface ExportSession {
  id: string
  taskId: string
  kind: 'study' | 'break'
  startedAt: string
  /** 아직 재는 중이면 null */
  endedAt: string | null
  /** 사용자가 고친 시간(초). 고치지 않았으면 null */
  creditedSeconds: number | null
}

/** 저장소가 모든 프로젝트에서 읽어 온 원본 */
export interface ExportSource {
  currentProjectId: string | null
  projects: Project[]
  subjects: Omit<Subject, 'progress'>[]
  tasks: StudyTask[]
  fixedEvents: FixedEvent[]
  materials: Omit<Material, 'completedByTask'>[]
  problems: (BaekjoonProblem & { projectId: string })[]
  /** 백준 문제의 풀이 기록 */
  attempts: (ProblemAttempt & { projectId: string })[]
  codingSettings: (CodingSettings & { projectId: string })[]
  /** solved.ac에서 불러온 풀이. 연결한 계정과 토큰은 넣지 않는다. */
  externalSolves: ExternalSolve[]
  sessions: ExportSession[]
  /** 지운 일정에 남은 공부 기록 */
  kept: KeptRecord[]
  /** 과목과 프로젝트를 보관했던 기간 */
  archivePeriods: ArchivePeriod[]
  settings: Settings
}

const SECRET = /token|secret|passw|signature|credential|session|jwt|auth|api[-_]?key|access[-_]?key|^(key|sig|sid|code|pwd)$/i

/** 주소에 든 로그인 정보와 인증 값을 뺀다. */
export function withoutSecrets(href: string) {
  if (!URL.canParse(href)) return ''
  const url = new URL(href)
  url.username = ''
  url.password = ''
  for (const name of [...url.searchParams.keys()]) if (SECRET.test(name)) url.searchParams.delete(name)
  if (SECRET.test(url.hash.replace(/[=&]/g, ' '))) url.hash = ''
  return url.href
}

/** 서버 경로에는 계정 ID가 들어 있어 넣지 않는다. */
function exportContent(content: MaterialContent | null) {
  if (!content) return null
  if (content.type === 'link') return { type: content.type, url: withoutSecrets(content.url) }
  const { type, name, mimeType, size, pages, local } = content
  return { type, name, mimeType, size, pages, storedOn: local ? 'device' : 'server' }
}

export function buildExport(source: ExportSource, exportedAt: string) {
  const { currentProjectId, projects, subjects, tasks, fixedEvents, materials, problems, attempts, codingSettings, externalSolves, sessions, kept, archivePeriods, settings } = source
  return {
    format: 'study-planner-export',
    version: 1,
    exportedAt,
    projects,
    subjects: subjects.map((s) => {
      const own = tasks.filter((t) => t.subjectId === s.id)
      return { ...s, progress: own.length ? own.filter((t) => t.done).length / own.length : 0 }
    }),
    tasks,
    fixedEvents,
    materials: materials.map((m) => {
      const full = { ...m, completedByTask: tasks.flatMap((t) => (t.materialId === m.id && t.done && t.sectionId ? [t.sectionId] : [])) }
      const finished = doneIds(full)
      return {
        id: m.id, subjectId: m.subjectId, kind: m.kind, title: m.title, source: /^https?:/i.test(m.source) ? withoutSecrets(m.source) : m.source, unit: m.unit, ...progressOf(full),
        sections: m.sections.map((s) => ({ ...s, ...(s.url ? { url: withoutSecrets(s.url) } : {}), done: finished.has(s.id) })),
        content: exportContent(m.content),
      }
    }),
    baekjoonProblems: problems,
    baekjoonAttempts: attempts,
    codingSettings,
    solvedAcSolves: externalSolves,
    timerSessions: sessions,
    deletedTaskRecords: kept,
    archivePeriods,
    settings: { currentProjectId, notifications: settings.notifications, restWeekdays: settings.restWeekdays, restDates: settings.restDates },
  }
}

type Cell = string | number | null | undefined
/** 엑셀에서 한글이 깨지지 않게 BOM을 붙이고, 수식으로 실행될 글 앞에는 작은따옴표를 붙인다. */
export function toCsv(rows: Cell[][]) {
  const cell = (value: Cell) => {
    const text = typeof value === 'string' && /^\s*[=+\-@]/.test(value) ? `'${value}` : String(value ?? '')
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
  }
  return `\uFEFF${rows.map((row) => `${row.map(cell).join(',')}\r\n`).join('')}`
}

const names = ({ projects, subjects }: ExportSource) => {
  const project = new Map(projects.map((p) => [p.id, p.name]))
  const subject = new Map(subjects.map((s) => [s.id, s]))
  return (subjectId: string) => {
    const found = subject.get(subjectId)
    return [found && project.get(found.projectId), found?.name]
  }
}

/** 학습 일정과 고정 일정 */
export function scheduleCsv(source: ExportSource) {
  const nameOf = names(source)
  const material = new Map(source.materials.map((m) => [m.id, m]))
  const rows: Cell[][] = [
    ...source.tasks.map((t) => {
      const m = material.get(t.materialId ?? '')
      return ['학습', t.date, t.startTime, '', t.plannedMinutes, ...nameOf(t.subjectId), t.title, t.scope, m?.title, m?.sections.find((s) => s.id === t.sectionId)?.title,
        t.done ? '완료' : '미완료', t.doneOn, t.studiedSeconds + t.loggedSeconds]
    }),
    ...source.fixedEvents.map((e) => ['고정', e.date, e.startTime, e.endTime, '', '', '', e.title, '', '', '', '', '', '']),
  ]
  rows.sort((a, b) => `${a[1]} ${a[2]}`.localeCompare(`${b[1]} ${b[2]}`))
  return toCsv([['종류', '날짜', '시작', '끝', '계획(분)', '프로젝트', '과목', '일정', '범위', '자료', '단원', '상태', '끝낸 날', '공부 시간(초)'], ...rows])
}

const pad = (n: number) => String(n).padStart(2, '0')
/** 이 기기의 시간대로 적은 날짜와 시각 */
const local = (at: string) => {
  const d = new Date(at)
  return [`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`]
}

/** 타이머로 잰 구간과 직접 적은 시간. 휴식을 빼고 더하면 일정에 쌓인 공부 시간과 같다. 지운 일정의 기록도 넣는다. */
export function studyCsv(source: ExportSource) {
  const nameOf = names(source)
  const tasks = [...source.tasks, ...source.kept]
  const sessions = [...source.sessions, ...source.kept.flatMap((k) => k.sessions.map((s) => ({ ...s, taskId: k.id })))]
  const deleted = new Set(source.kept.map((k) => k.id))
  const task = new Map(tasks.map((t) => [t.id, t]))
  const about = (t: (typeof tasks)[number]) => [...nameOf(t.subjectId), t.title, t.scope, deleted.has(t.id) ? '지운 일정' : '']
  const recorded = new Map<string, number>()
  const rows: Cell[][] = []
  for (const s of sessions) {
    const t = task.get(s.taskId)
    if (!t || !s.endedAt) continue
    const seconds = s.creditedSeconds ?? Math.max(0, Math.floor((Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 1000))
    if (s.kind === 'study') recorded.set(t.id, (recorded.get(t.id) ?? 0) + seconds)
    const [day, from] = local(s.startedAt)
    const [endDay, to] = local(s.endedAt)
    rows.push([s.kind === 'study' ? '타이머' : '휴식', day, from, endDay, to, seconds, ...about(t)])
  }
  for (const t of tasks) {
    const rest = t.studiedSeconds - (recorded.get(t.id) ?? 0)
    // 구간을 저장하기 전에 잰 시간은 합계만 남아 있다.
    if (rest > 0) rows.push(['구간 없는 타이머', t.date, '', '', '', rest, ...about(t)])
    if (t.loggedSeconds > 0) rows.push(['직접 입력', t.doneOn, '', '', '', t.loggedSeconds, ...about(t)])
  }
  rows.sort((a, b) => `${a[1]} ${a[2]}`.localeCompare(`${b[1]} ${b[2]}`))
  return toCsv([['종류', '날짜', '시작', '끝난 날짜', '끝', '시간(초)', '프로젝트', '과목', '일정', '범위', '비고'], ...rows])
}
