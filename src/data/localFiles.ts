/**
 * 이 브라우저의 IndexedDB에 두는 자료 파일. 계정 ID로 나눠 저장한다.
 * cache: 서버 파일의 사본. 동의한 계정만 저장하고 로그아웃하면 지운다.
 * only: 서버에 없는 원본. 로그아웃해도 남기고, 사용자가 지울 때만 지운다.
 */
interface LocalFile { key: string; owner: string; materialId: string; version: string; kind: 'cache' | 'only'; blob: Blob; usedAt: number }

const CACHE_LIMIT = 500_000_000
const consentKey = (owner: string) => `planner-files-v1:${owner}:keep`
const keyOf = (owner: string, materialId: string, version: string) => `${owner}/${materialId}/${version}`

let opening: Promise<IDBDatabase> | undefined
function open() {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('planner-files', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('files', { keyPath: 'key' }).createIndex('owner', 'owner')
    request.onsuccess = () => {
      const database = request.result
      const forget = () => { opening = undefined }
      database.onclose = forget
      database.onversionchange = () => { database.close(); forget() }
      resolve(database)
    }
    request.onerror = () => reject(request.error)
  }).catch((error: unknown) => { opening = undefined; throw error })
  return opening
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void) {
  const database = await open()
  return new Promise<T | undefined>((resolve, reject) => {
    const transaction = database.transaction('files', mode)
    const request = work(transaction.objectStore('files'))
    transaction.oncomplete = () => resolve(request?.result)
    transaction.onabort = transaction.onerror = () => reject(transaction.error)
  })
}
const all = async (owner?: string) => await run<LocalFile[]>('readonly', (store) => owner ? store.index('owner').getAll(owner) : store.getAll()) ?? []
const remove = (rows: LocalFile[]) => rows.length ? run('readwrite', (store) => { for (const row of rows) store.delete(row.key) }) : undefined

export function keepsFiles(owner: string): boolean | null {
  try {
    const value = localStorage.getItem(consentKey(owner))
    return value === null ? null : value === 'yes'
  } catch { return false }
}
export async function setKeepsFiles(owner: string, keep: boolean) {
  localStorage.setItem(consentKey(owner), keep ? 'yes' : 'no')
  if (!keep) await clearCachedFiles(owner)
}

export async function readLocalFile(owner: string, materialId: string, version: string) {
  const row = await run<LocalFile | undefined>('readonly', (store) => store.get(keyOf(owner, materialId, version)))
  if (!row) return null
  if (row.kind === 'cache') await run('readwrite', (store) => { store.put({ ...row, usedAt: Date.now() }) }).catch(() => {})
  return row.blob
}

export async function saveLocalFile(owner: string, materialId: string, version: string, kind: LocalFile['kind'], blob: Blob) {
  if (kind === 'cache') {
    const cached = (await all(owner)).filter((row) => row.kind === 'cache').sort((a, b) => a.usedAt - b.usedAt)
    let size = cached.reduce((sum, row) => sum + row.blob.size, blob.size)
    const drop: LocalFile[] = []
    for (const row of cached) {
      if (size <= CACHE_LIMIT) break
      drop.push(row)
      size -= row.blob.size
    }
    await remove(drop)
  } else await navigator.storage?.persist?.().catch(() => false)
  await run('readwrite', (store) => { store.put({ key: keyOf(owner, materialId, version), owner, materialId, version, kind, blob, usedAt: Date.now() }) })
}

/** 자료에 딸린 기기 파일을 지운다. keep은 지금 쓰는 버전이다. */
export async function removeLocalFiles(owner: string, materialIds: string[], keep?: string) {
  await remove((await all(owner)).filter((row) => materialIds.includes(row.materialId) && row.version !== keep))
}
export const clearCachedFiles = async (owner: string) => { await remove((await all(owner)).filter((row) => row.kind === 'cache')) }
export const clearAllFiles = async (owner: string) => { await remove(await all(owner)) }
/** 로그아웃하지 않고 계정이 바뀐 경우에도 앞 계정의 사본을 남기지 않는다. */
export const clearOtherCaches = async (owner: string) => { await remove((await all()).filter((row) => row.owner !== owner && row.kind === 'cache')) }

export async function localUsage(owner: string) {
  const rows = await all(owner)
  const sum = (kind: LocalFile['kind']) => {
    const own = rows.filter((row) => row.kind === kind)
    return { count: own.length, bytes: own.reduce((total, row) => total + row.blob.size, 0) }
  }
  return { cache: sum('cache'), only: sum('only') }
}
