import { useState } from 'react'
import { routes } from '@/app/routes'
import { Button } from '@/components/Button'
import { authRepository } from '@/data'
import { fileSize } from '@/data/fileRules'
import { clearAllFiles, localUsage } from '@/data/localFiles'
import { notify } from '@/lib/notify'

/** 서버에 없는 파일이 이 기기에 있으면, 남길지 지울지 묻고 로그아웃한다. */
export function SignOutButton({ accountId }: { accountId?: string }) {
  const [only, setOnly] = useState<{ count: number; bytes: number }>()
  const [pending, setPending] = useState(false)
  async function leave(erase: boolean) {
    setPending(true)
    try {
      if (erase && accountId) await clearAllFiles(accountId)
      await authRepository.signOut()
      window.location.replace(routes.login.path)
    } catch {
      setPending(false)
      notify('로그아웃하지 못했어요. 다시 시도해 주세요.')
    }
  }
  async function start() {
    const usage = accountId ? await localUsage(accountId).catch(() => null) : null
    if (usage?.only.count) setOnly(usage.only)
    else await leave(false)
  }
  if (!only) return <Button variant="outline" disabled={pending} onClick={() => void start()}>로그아웃</Button>
  return (
    <div role="group" aria-label="로그아웃 확인" className="w-full border-t border-ink pt-5">
      <p>이 기기에만 저장한 파일이 {only.count}개({fileSize(only.bytes)}) 있어요. 남겨 두면 이 계정으로 다시 로그인했을 때 열 수 있어요. 함께 쓰는 기기라면 지워 주세요. 지운 파일은 되돌릴 수 없어요.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button autoFocus disabled={pending} onClick={() => void leave(false)}>남기고 로그아웃</Button>
        <Button className="!bg-danger" disabled={pending} onClick={() => void leave(true)}>지우고 로그아웃</Button>
        <Button variant="quiet" disabled={pending} onClick={() => setOnly(undefined)}>취소</Button>
      </div>
    </div>
  )
}
