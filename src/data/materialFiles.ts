import { FileError, fileErrorCode, serverRefusal, type StorageUsage } from './fileRules'
import { keepsFiles, readLocalFile, removeLocalFiles, saveLocalFile } from './localFiles'
import type { DownloadOptions, UploadOptions } from './repository'
import { db, owner, supabaseUrl } from './supabaseClient'
import type { Material, MaterialContent } from './types'

/** Supabase가 정한 재개 업로드의 조각 크기. 이보다 작으면 한 번에 올린다. */
const CHUNK = 6 * 1024 * 1024
const bucket = () => db().storage.from('study-materials')
type FileContent = Extract<MaterialContent, { type: 'file' }>
type Stored = Pick<Material, 'id' | 'content'>

export const fileVersion = (content: FileContent) => content.local ?? content.path ?? 'legacy'
/** path가 없는 자료는 경로를 저장하기 전에 올린 파일이다. */
const serverPath = (uid: string, { id, content }: Stored) =>
  content?.type === 'file' && !content.local ? content.path ?? `${uid}/${id}` : null

async function sessionOwner() {
  const { data } = await db().auth.getSession()
  if (!data.session) throw new FileError('open', 'auth')
  return data.session.user.id
}

export async function getStorageUsage(): Promise<StorageUsage | null> {
  const { data, error } = await db().rpc('storage_usage')
  return error ? null : data as StorageUsage
}

function endpoint() {
  const url = new URL(supabaseUrl)
  // 큰 파일은 Storage 전용 주소로 보내는 편이 빠르다.
  if (url.hostname.endsWith('.supabase.co')) url.hostname = url.hostname.replace(/\.supabase\.co$/, '.storage.supabase.co')
  return new URL('/storage/v1/upload/resumable', url).href
}

async function resumable(uid: string, materialId: string, file: File, { onProgress, signal }: UploadOptions) {
  const { Upload } = await import('tus-js-client')
  signal?.throwIfAborted()
  const fingerprint = `planner:${uid}:${materialId}:${file.name}:${file.size}:${file.lastModified}`
  const metadata = { bucketName: 'study-materials', objectName: `${uid}/${materialId}/${crypto.randomUUID()}`, contentType: file.type }
  await new Promise<void>((resolve, reject) => {
    const upload = new Upload(file, {
      endpoint: endpoint(), chunkSize: CHUNK, uploadDataDuringCreation: true, removeFingerprintOnSuccess: true,
      retryDelays: [0, 2000, 5000, 10000], metadata, fingerprint: async () => fingerprint,
      onBeforeRequest: async (request) => {
        const { data } = await db().auth.getSession()
        request.setHeader('Authorization', `Bearer ${data.session?.access_token ?? ''}`)
      },
      onProgress: (sent, total) => onProgress?.(sent / total),
      onSuccess: () => resolve(),
      onError: (error) => reject('originalResponse' in error ? { status: error.originalResponse?.getStatus() } : error),
    })
    signal?.addEventListener('abort', () => { void upload.abort(); reject(new DOMException('', 'AbortError')) }, { once: true })
    void upload.findPreviousUploads().then(([previous]) => {
      if (signal?.aborted) return
      if (previous?.metadata.objectName) {
        // 이어 올리는 파일은 처음 정한 경로에 저장된다.
        metadata.objectName = previous.metadata.objectName
        upload.resumeFromPreviousUpload(previous)
      }
      upload.start()
    }, reject)
  })
  return metadata.objectName
}

async function upload(uid: string, materialId: string, file: File, options: UploadOptions) {
  const refusal = serverRefusal(file.size, await getStorageUsage())
  if (refusal) throw new FileError('upload', refusal)
  try {
    if (file.size > CHUNK) return await resumable(uid, materialId, file, options)
    const path = `${uid}/${materialId}/${crypto.randomUUID()}`
    const { error } = await bucket().upload(path, file, { contentType: file.type })
    if (error) throw error
    if (options.signal?.aborted) {
      await removeServerFiles([path])
      throw new DOMException('', 'AbortError')
    }
    return path
  } catch (error) {
    throw new FileError('upload', fileErrorCode(error))
  }
}

/** 정리에 실패해도 저장은 끝난 것이다. 남은 파일은 다음 sweep에서 지운다. */
async function removeServerFiles(paths: string[]) {
  for (let i = 0; i < paths.length; i += 100) await bucket().remove(paths.slice(i, i + 100)).catch(() => {})
}
export async function sweepUnusedFiles() {
  const { data } = await db().rpc('unused_material_files')
  if (Array.isArray(data)) await removeServerFiles(data as string[])
}

/** 지웠거나 바꾼 자료의 파일을 서버와 이 기기에서 지운다. */
export async function discardFiles(materials: Stored[]) {
  const uid = await owner()
  await removeServerFiles(materials.flatMap((m) => serverPath(uid, m) ?? []))
  await removeLocalFiles(uid, materials.map((m) => m.id)).catch(() => {})
  await sweepUnusedFiles().catch(() => {})
}

/** 새 파일을 저장하고, 자료에 연결된 다음에만 이전 파일을 지운다. */
export async function replaceFile(previous: Stored, file: File, options: UploadOptions, link: (content: FileContent) => Promise<Material>) {
  const uid = await owner()
  const info = { type: 'file' as const, name: file.name, mimeType: file.type, size: file.size, ...(options.pages ? { pages: options.pages } : {}) }
  let content: FileContent
  if (options.deviceOnly) {
    content = { ...info, local: crypto.randomUUID() }
    try { await saveLocalFile(uid, previous.id, content.local!, 'only', file) }
    catch { throw new FileError('upload', 'device-storage') }
  } else content = { ...info, path: await upload(uid, previous.id, file, options) }
  let saved: Material
  try { saved = await link(content) }
  catch (error) {
    if (content.path) await removeServerFiles([content.path])
    else if (previous.content?.type === 'file') await removeLocalFiles(uid, [previous.id], fileVersion(previous.content)).catch(() => {})
    throw error
  }
  const old = serverPath(uid, previous)
  if (old) await removeServerFiles([old])
  await removeLocalFiles(uid, [previous.id], fileVersion(content)).catch(() => {})
  if (content.path && keepsFiles(uid)) await saveLocalFile(uid, previous.id, content.path, 'cache', file).catch(() => {})
  await sweepUnusedFiles().catch(() => {})
  return saved
}

async function download(path: string, { onProgress, signal }: DownloadOptions, content: FileContent) {
  try {
    // 동의하지 않은 사본이 브라우저 캐시에 남지 않게 한다. 예전 경로는 덮어쓴 파일이라 캐시가 틀릴 수도 있다.
    const { data, error } = await bucket().download(path, {}, { cache: 'no-store', signal }).asStream()
    if (error) throw error
    const reader = data.getReader()
    const parts: BlobPart[] = []
    let received = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value as BlobPart)
      received += value.byteLength
      if (content.size) onProgress?.(received / content.size)
    }
    if (content.size && received !== content.size) throw new TypeError('Incomplete download')
    return new Blob(parts, { type: content.mimeType })
  } catch (error) {
    throw new FileError('open', fileErrorCode(error))
  }
}

export async function openFile(material: Stored, options: DownloadOptions) {
  if (material.content?.type !== 'file') throw new FileError('open', 'missing')
  const uid = await sessionOwner()
  const version = fileVersion(material.content)
  const local = await readLocalFile(uid, material.id, version).catch(() => null)
  if (local) return local
  const path = serverPath(uid, material)
  if (!path) throw new FileError('open', 'device')
  const file = await download(path, options, material.content)
  if (keepsFiles(uid)) await saveLocalFile(uid, material.id, version, 'cache', file).catch(() => {})
  return file
}

/** 로그아웃한 뒤 이어 올리기 주소와 파일 이름이 남지 않게 한다. */
export function clearPendingUploads(uid: string) {
  try { for (const key of Object.keys(localStorage)) if (key.startsWith(`tus::planner:${uid}:`)) localStorage.removeItem(key) }
  catch { /* 저장소를 막은 브라우저에는 남은 기록도 없다. */ }
}
