/** 자료 파일의 크기, 형식, 오류 규칙. 화면과 저장소가 함께 쓴다. */
export const DEFAULT_FILE_LIMIT = 10 * 1024 * 1024
export const STORAGE_WARNING_BYTES = 800_000_000

export interface StorageUsage {
  /** 모든 계정이 함께 쓴 용량 */
  usedBytes: number
  ownBytes: number
  quotaBytes: number
  fileLimitBytes: number
}

const types: Record<string, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
}
export const acceptedFiles = [...new Set(Object.values(types)), ...Object.keys(types).map((ext) => `.${ext}`)].join(',')

export type FileErrorCode = 'type' | 'too-large' | 'no-space' | 'auth' | 'network' | 'missing' | 'blocked' | 'device' | 'device-storage' | 'aborted' | 'unknown'
const upload: Partial<Record<FileErrorCode, string>> = {
  'too-large': '서버에 올릴 수 있는 크기를 넘었어요. 더 작은 파일을 고르거나 이 기기에만 저장해 주세요.',
  'no-space': '서버 저장 공간이 부족해요. 쓰지 않는 자료를 지우거나 이 기기에만 저장해 주세요.',
  type: '서버가 받지 않는 파일 형식이에요. PDF, JPG, PNG, WebP, GIF를 넣어 주세요.',
  auth: '로그인이 끝나서 파일을 올리지 못했어요. 다시 로그인해 주세요.',
  network: '연결이 끊겨 파일을 다 올리지 못했어요. 다시 누르면 큰 파일은 올리던 곳부터 이어져요.',
  blocked: '무료 사용량을 넘어 서버가 파일을 받지 않고 있어요. 이 기기에만 저장할 수 있어요.',
  'device-storage': '이 브라우저에 파일을 저장하지 못했어요. 기기의 남은 공간과 시크릿 모드인지 확인해 주세요.',
  aborted: '파일 올리기를 멈췄어요.',
}
const open: Partial<Record<FileErrorCode, string>> = {
  auth: '로그인이 끝나서 파일을 받지 못했어요. 다시 로그인해 주세요.',
  network: '파일을 받는 중에 연결이 끊겼어요. 인터넷 연결을 확인하고 다시 시도해 주세요.',
  missing: '서버에 파일이 없어요. 자료 수정에서 파일을 다시 넣어 주세요.',
  blocked: '무료 사용량을 넘어 서버가 파일을 보내지 않고 있어요. 이번 달 사용량이 초기화된 뒤 다시 열어 주세요.',
  device: '다른 기기에만 저장된 파일이에요.',
}

/** 올리기 실패와 열기 실패를 나눠서 안내한다. */
export class FileError extends Error {
  readonly stage: 'upload' | 'open'
  readonly code: FileErrorCode
  constructor(stage: 'upload' | 'open', code: FileErrorCode) {
    super((stage === 'upload' ? upload : open)[code] ?? (stage === 'upload' ? '파일을 올리지 못했어요. 잠시 뒤 다시 시도해 주세요.' : '파일을 받지 못했어요. 잠시 뒤 다시 시도해 주세요.'))
    this.stage = stage
    this.code = code
  }
}

/** Storage API는 HTTP 400으로 답하면서 본문의 statusCode에 실제 이유를 담기도 한다. */
export function fileErrorCode(error: unknown): FileErrorCode {
  const e = (error ?? {}) as { name?: string; message?: string; status?: number; statusCode?: string | number; code?: string }
  if (e.name === 'AbortError') return 'aborted'
  const status = Number(e.statusCode) || e.status || 0
  if (status === 413) return 'too-large'
  if (status === 415) return 'type'
  if (status === 402) return 'blocked'
  if (status === 404 || e.code === 'NoSuchKey') return 'missing'
  if (status === 401 || status === 403) return 'auth'
  return status ? 'unknown' : 'network'
}

/** 브라우저가 형식을 비워 두는 경우가 있어 확장자로 채우고, PDF는 실제 내용도 확인한다. */
export async function checkFile(file: File): Promise<File | string> {
  const ext = file.name.split('.').at(-1)?.toLowerCase() ?? ''
  const type = Object.values(types).includes(file.type) ? file.type : file.type ? undefined : types[ext]
  if (!type) return 'PDF, JPG, PNG, WebP, GIF 파일만 넣을 수 있어요.'
  if (!file.size) return '내용이 없는 파일이에요.'
  if (type === 'application/pdf' && !(await file.slice(0, 1024).text()).includes('%PDF-')) return 'PDF 형식이 아닌 파일이에요. 원래 프로그램에서 PDF로 다시 저장해 주세요.'
  const name = file.name.length > 255 ? `${file.name.slice(0, 250 - ext.length)}.${ext}` : file.name
  return type === file.type && name === file.name ? file : new File([file], name, { type, lastModified: file.lastModified })
}

/** 1MB = 1,000,000바이트로 적는다. */
export function fileSize(bytes: number) {
  if (bytes < 100_000) return `${Math.max(bytes ? 1 : 0, Math.round(bytes / 1000)).toLocaleString('ko')}KB`
  const mb = bytes / 1_000_000
  return `${(mb < 10 ? Math.round(mb * 10) / 10 : Math.round(mb)).toLocaleString('ko')}MB`
}
export const limitLabel = (bytes: number) => `${Math.floor(bytes / 1_048_576)}MB`

/** 서버에 올릴 수 없는 이유. 올릴 수 있으면 null */
export function serverRefusal(size: number, usage: StorageUsage | null | undefined): FileErrorCode | null {
  if (size > (usage?.fileLimitBytes ?? DEFAULT_FILE_LIMIT)) return 'too-large'
  return usage && usage.usedBytes + size > usage.quotaBytes ? 'no-space' : null
}
