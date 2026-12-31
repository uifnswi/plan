import { useState } from 'react'
import { TextInput } from '@/components/Field'
import { FilterTabs } from '@/components/FilterTabs'
import { isMock } from '@/data'
import { acceptedFiles, checkFile, DEFAULT_FILE_LIMIT, FileError, fileSize, limitLabel, serverRefusal } from '@/data/fileRules'
import { useStorageUsage } from '@/data/hooks'
import type { MaterialContent } from '@/data/types'
import { StorageStatus, StorageWarning } from './StorageStatus'

const isReal = import.meta.env.VITE_DATA_SOURCE === 'supabase'
type Place = 'server' | 'device'
const places: { value: Place; label: string }[] = [{ value: 'server', label: '서버에 저장' }, { value: 'device', label: '이 기기에만 저장' }]

interface Props {
  current: MaterialContent | null
  file?: File
  deviceOnly: boolean
  disabled: boolean
  /** PDF는 실제 쪽수를 함께 넘긴다. */
  onFile: (file: File | undefined, pages?: number) => void
  onChecking: (checking: boolean) => void
  onDeviceOnly: (deviceOnly: boolean) => void
}

/** 실제 쪽수. 앱에서 열 수 없는 PDF면 이유 */
async function readPages(file: File): Promise<number | string> {
  try {
    const { countPages, pdfFailure } = await import('./pdf')
    return await countPages(file).catch((error: unknown) => ({
      password: '암호가 걸린 PDF예요. 암호를 푼 파일로 넣어 주세요.',
      broken: '손상된 PDF라 쪽수를 읽을 수 없어요. 원본을 확인해 주세요.',
      tool: 'PDF의 쪽수를 읽지 못했어요. 파일을 다시 골라 주세요.',
    })[pdfFailure(error)])
  } catch { return 'PDF 보기 도구를 불러오지 못했어요. 새로고침한 뒤 다시 골라 주세요.' }
}

/** 자료 파일과 저장할 곳을 고른다. */
export function FilePicker({ current, file, deviceOnly, disabled, onFile, onChecking, onDeviceOnly }: Props) {
  const { data: usage } = useStorageUsage()
  const [error, setError] = useState<string>()
  const [checking, setChecking] = useState(false)
  const refusal = isReal && file && !deviceOnly ? serverRefusal(file.size, usage) : null
  return (
    <div className="mt-2">
      {current?.type === 'file' && !file && <p className="mb-2 break-all">지금 파일: {current.name}{current.local ? ' (넣은 기기에만 저장)' : ''}</p>}
      <p className="mb-2 text-caption text-muted">
        PDF, JPG, PNG, WebP, GIF를 넣을 수 있어요.
        {isReal && ` 서버에는 파일 하나에 ${limitLabel(usage?.fileLimitBytes ?? DEFAULT_FILE_LIMIT)}까지 올릴 수 있고, 더 큰 파일은 이 기기에만 저장할 수 있어요.`}
        {isMock && ' 지금은 예시 버전이라 새로고침하면 파일이 사라져요. 파일은 이 기기 밖으로 나가지 않아요.'}
      </p>
      <TextInput
        type="file" aria-label="PDF나 이미지 파일" accept={acceptedFiles} required={current?.type !== 'file'} disabled={disabled}
        className="py-1.5 !pl-1.5 file:mr-3 file:h-9 file:cursor-pointer file:rounded-lg file:border-0 file:bg-ink file:px-4 file:font-medium file:text-paper"
        onChange={async (event) => {
          const input = event.currentTarget
          const picked = input.files?.[0]
          setError(undefined)
          onFile(undefined)
          const watch = (on: boolean) => { setChecking(on); onChecking(on) }
          if (!picked) return watch(false)
          watch(true)
          const checked = await checkFile(picked).catch(() => '파일을 읽지 못했어요. 다시 골라 주세요.')
          const pages = typeof checked !== 'string' && checked.type === 'application/pdf' ? await readPages(checked) : undefined
          // 확인하는 동안 다른 파일을 골랐으면 그 파일만 따른다.
          if (input.files?.[0] !== picked) return
          watch(false)
          const problem = typeof checked === 'string' ? checked : typeof pages === 'string' ? pages : null
          if (problem) { input.value = ''; setError(problem) }
          else if (typeof checked !== 'string') onFile(checked, pages as number | undefined)
        }}
      />
      {checking && <p role="status" className="mt-1.5 text-muted">파일을 확인하는 중이에요</p>}
      {error && <p role="alert" className="mt-1.5 text-danger">{error}</p>}
      {isReal && file && (
        <div className={`mt-3 ${disabled ? 'pointer-events-none opacity-45' : ''}`} inert={disabled}>
          <p className="font-medium">저장할 곳</p>
          <FilterTabs label="저장할 곳" options={places} value={deviceOnly ? 'device' : 'server'} onChange={(place) => onDeviceOnly(place === 'device')} />
          <p className="mt-1.5 text-caption text-muted">
            {deviceOnly
              ? '서버 용량을 쓰지 않고, 진도는 다른 기기와 이어져요. 브라우저의 사이트 데이터를 지우면 파일도 사라지니 원본을 따로 보관해 주세요.'
              : '로그인한 모든 기기에서 열 수 있어요.'}
          </p>
          {refusal && <p role="alert" className="mt-2 text-danger">이 파일은 {fileSize(file.size)}예요. {new FileError('upload', refusal).message}</p>}
        </div>
      )}
      {isReal && <div className="mt-2"><StorageStatus compact /><StorageWarning /></div>}
    </div>
  )
}
