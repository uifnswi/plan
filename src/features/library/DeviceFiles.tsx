import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/Button'
import { Switch } from '@/components/Switch'
import { fileSize } from '@/data/fileRules'
import { clearCachedFiles, keepsFiles, localUsage, setKeepsFiles } from '@/data/localFiles'
import { notify } from '@/lib/notify'

/** 설정 화면의 기기 내 파일 관리 */
export function DeviceFiles({ accountId }: { accountId: string }) {
  const client = useQueryClient()
  const [keep, setKeep] = useState(() => keepsFiles(accountId) === true)
  const { data } = useQuery({ queryKey: ['local-files', accountId], queryFn: () => localUsage(accountId), networkMode: 'always', gcTime: 0, staleTime: 0, retry: false })
  const refresh = () => client.invalidateQueries({ queryKey: ['local-files'] })
  const failed = () => notify('이 브라우저에서 기기 저장소를 사용할 수 없어요.')
  return (
    <div className="mt-6 border-t border-line pt-5">
      <div className="flex items-center justify-between gap-5">
        <div>
          <p className="font-medium">연 파일을 이 기기에 저장</p>
          <p className="text-caption text-muted">다시 열 때 내려받지 않아요. 로그아웃하거나 끄면 사본을 지워요. 함께 쓰는 기기에서는 꺼 두세요.</p>
        </div>
        <Switch label="연 파일을 이 기기에 저장" checked={keep} onChange={(on) => { setKeepsFiles(accountId, on).then(() => { setKeep(on); return refresh() }).catch(failed) }} />
      </div>
      {data && (data.cache.count > 0 || data.only.count > 0) && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-caption text-muted">
            {data.cache.count > 0 && <>사본 {data.cache.count}개, {fileSize(data.cache.bytes)}<br /></>}
            {data.only.count > 0 && <>이 기기에만 있는 파일 {data.only.count}개, {fileSize(data.only.bytes)}</>}
          </p>
          {data.cache.count > 0 && <Button variant="outline" onClick={() => { clearCachedFiles(accountId).then(() => { notify('사본을 지웠어요'); return refresh() }).catch(failed) }}>사본 지우기</Button>}
        </div>
      )}
    </div>
  )
}
