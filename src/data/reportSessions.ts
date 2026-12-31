export interface ReportSession {
  taskId: string
  startedAt: string
  endedAt: string
  creditedSeconds?: number | null
}

export interface ReportTimeEntry {
  taskId: string
  date: string
  startMinute: number
  seconds: number
}

const pad = (number: number) => String(number).padStart(2, '0')

/** Split at local midnight and chart bucket boundaries, keeping the timer's recorded total. */
export function splitReportSession(session: ReportSession): ReportTimeEntry[] {
  const start = Date.parse(session.startedAt)
  const end = Date.parse(session.endedAt)
  const slices: ReportTimeEntry[] = []
  const credited = session.creditedSeconds

  for (let cursor = start; cursor < end;) {
    const local = new Date(cursor)
    const date = `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`
    const startMinute = local.getHours() * 60 + local.getMinutes()
    const boundary = new Date(cursor)
    boundary.setHours(startMinute < 720 ? 12 : startMinute < 1080 ? 18 : 24, 0, 0, 0)
    const next = Math.min(boundary.getTime(), end)
    const accumulated = (at: number) => credited == null
      ? Math.floor((at - start) / 1000)
      : Math.floor((at - start) / (end - start) * credited)
    const seconds = accumulated(next) - accumulated(cursor)
    if (seconds > 0) slices.push({ taskId: session.taskId, date, startMinute, seconds })
    cursor = next
  }

  if (start === end && credited && Number.isFinite(start)) {
    const local = new Date(start)
    slices.push({
      taskId: session.taskId,
      date: `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`,
      startMinute: local.getHours() * 60 + local.getMinutes(),
      seconds: credited,
    })
  }

  return slices
}
