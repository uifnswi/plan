import type { QueryClient } from '@tanstack/react-query'
import { notify } from '@/lib/notify'

const prefix = 'planner-offline-v1'
const snapshotKeys = new Set(['projects', 'project', 'subjects', 'tasks', 'kept-records', 'fixed-events', 'materials', 'settings', 'report', 'plan-history', 'ai-connection', 'ai-examples', 'baekjoon', 'coding-attempts', 'coding-settings'])
const key = (id: string, kind: string) => `${prefix}:${id}:${kind}`
const enabled = (id: string) => localStorage.getItem(key(id, 'enabled')) === 'yes'

interface OfflineCompletion { taskId: string; date: string }

export function offlineEnabled(id: string) {
  try { return enabled(id) } catch { return false }
}

export function setOfflineEnabled(id: string, on: boolean) {
  if (on) localStorage.setItem(key(id, 'enabled'), 'yes')
  else clearOffline(id)
}

export function clearOffline(id: string) {
  try {
    const ownedPrefix = `${prefix}:${id}:`
    for (const entry of Object.keys(localStorage)) if (entry.startsWith(ownedPrefix)) localStorage.removeItem(entry)
  } catch {
    // Blocked browser storage has no writable offline data.
  }
}

export function readOfflineQueries(id: string, client: QueryClient) {
  if (!offlineEnabled(id)) return
  try {
    const data = JSON.parse(localStorage.getItem(key(id, 'snapshot')) ?? '[]')
    for (const row of data) {
      if (Array.isArray(row.key) && snapshotKeys.has(row.key[0]) && typeof row.at === 'number') {
        client.setQueryData(row.key, row.data, { updatedAt: row.at })
      }
    }
  } catch { /* A damaged snapshot can be refreshed the next time the app is online. */ }
}

export function writeOfflineQueries(id: string, client: QueryClient) {
  if (!offlineEnabled(id) || !navigator.onLine) return
  const queries = client.getQueryCache().getAll()
    .filter((query) => snapshotKeys.has(String(query.queryKey[0])) && query.state.data !== undefined)
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
  const rows = []
  let size = 0
  for (const query of queries) {
    const entry = JSON.stringify({ key: query.queryKey, data: query.state.data, at: query.state.dataUpdatedAt })
    if (size + entry.length > 1_000_000) continue
    rows.push(entry)
    size += entry.length
  }
  try { localStorage.setItem(key(id, 'snapshot'), `[${rows.join(',')}]`) }
  catch { notify('이 기기에 오프라인 데이터를 저장할 공간이 부족해요.') }
}

export function queueCompletion(id: string, completion: OfflineCompletion) {
  if (!offlineEnabled(id)) throw new Error('오프라인 저장을 먼저 켜 주세요.')
  localStorage.setItem(key(id, `task:${completion.taskId}`), JSON.stringify(completion))
}

export function readCompletions(id: string): { key: string; value: string; completion: OfflineCompletion }[] {
  if (!offlineEnabled(id)) return []
  const queuePrefix = key(id, 'task:')
  return Object.keys(localStorage).filter((entry) => entry.startsWith(queuePrefix)).flatMap((entry) => {
    const value = localStorage.getItem(entry)
    if (!value) return []
    try {
      const completion = JSON.parse(value) as OfflineCompletion
      return typeof completion.taskId === 'string' && typeof completion.date === 'string'
        ? [{ key: entry, value, completion }] : []
    } catch { return [] }
  })
}

export function removeCompletion(entry: { key: string; value: string }) {
  if (localStorage.getItem(entry.key) === entry.value) localStorage.removeItem(entry.key)
}
