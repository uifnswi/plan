import { fileSize, STORAGE_WARNING_BYTES } from '@/data/fileRules'
import { useStorageUsage } from '@/data/hooks'

/** 서버 전체 용량. 모든 계정이 함께 쓴다. */
export function StorageStatus({ compact }: { compact?: boolean }) {
  const { data: usage, isPending } = useStorageUsage()
  if (isPending) return <p className="text-caption text-muted">서버 용량을 확인하고 있어요</p>
  if (!usage) return <p className="text-caption text-muted">서버 용량을 확인할 수 없어요.</p>
  const left = Math.max(0, usage.quotaBytes - usage.usedBytes)
  const ratio = Math.min(1, usage.usedBytes / usage.quotaBytes)
  return (
    <div>
      {compact ? (
        <p className="text-caption text-muted">서버 전체 {fileSize(usage.quotaBytes)} 중 {fileSize(left)} 남았어요.</p>
      ) : (
        <>
          <p className="text-item font-semibold">{fileSize(left)} 남음</p>
          <div role="meter" aria-label="서버 전체 저장 용량" aria-valuenow={Math.round(ratio * 100)} aria-valuemin={0} aria-valuemax={100} className="my-2 h-3 max-w-md border border-ink">
            <div className="h-full bg-ink" style={{ width: `${ratio * 100}%` }} />
          </div>
          <p className="text-caption text-muted">서버 전체 {fileSize(usage.quotaBytes)} 중 {fileSize(usage.usedBytes)} 사용. 내 파일은 {fileSize(usage.ownBytes)}예요.</p>
        </>
      )}
      {!compact && <StorageWarning />}
    </div>
  )
}

export function StorageWarning() {
  const { data: usage } = useStorageUsage()
  if (!usage || usage.usedBytes < STORAGE_WARNING_BYTES) return null
  return (
    <p role="status" className="mt-3 max-w-2xl rounded-xl bg-butter px-4 py-3">
      서버 저장 공간을 {fileSize(usage.usedBytes)} 썼어요. {fileSize(usage.quotaBytes)}를 넘으면 파일을 올리거나 받을 수 없으니, 쓰지 않는 자료를 지우거나 큰 파일은 이 기기에만 저장해 주세요.
    </p>
  )
}
