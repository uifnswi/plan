import { RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { routes, SOLVED_CALLBACK } from '@/app/routes'
import { Button } from '@/components/Button'
import { Sheet } from '@/components/Sheet'
import { Switch } from '@/components/Switch'
import { isMock } from '@/data'
import { tierName } from '@/data/coding'
import { useDisconnectSolved, useSolvedAccount, useSolvedAutoSync, useStartSolved, useSyncSolved } from '@/data/hooks'
import type { SolvedAccount, SolvedSync } from '@/data/types'
import { clockTime, shortDate } from '@/lib/date'
import { notify } from '@/lib/notify'
import { solvedReasons } from './solvedReasons'

/** 자동 동기화는 이 시간이 지나야 다시 한다. */
const AUTO_MS = 5 * 60_000
const when = (at: string) => {
  const d = new Date(at)
  const day = new Intl.DateTimeFormat('sv-SE').format(d)
  return `${shortDate(day)} ${clockTime(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`)}`
}
const summary = ({ reason, more, completed, listed }: SolvedSync) => (reason ? solvedReasons[reason]
  : listed === null ? '티어와 최근 기록은 불러왔지만 푼 문제 목록은 받지 못했어요. 1분쯤 뒤에 다시 동기화해 주세요.'
  : more ? '기록이 많아 일부만 불러왔어요. 다시 동기화하면 이어서 불러와요.'
    : completed ? `기록을 불러오고 일정 ${completed}개를 끝냈어요.` : '기록을 불러왔어요.')

/** solved.ac 계정의 연결 상태. 연결한 직후(connected)나 자동 동기화를 켠 계정만 저절로 불러온다. */
export function SolvedConnection({ connected }: { connected: boolean }) {
  const account = useSolvedAccount()
  const { mutate, busy } = useSyncSolved()
  const disconnect = useDisconnectSolved()
  const [open, setOpen] = useState<'connect' | 'manage' | null>(null)
  const [message, setMessage] = useState<string>()
  const started = useRef(false)
  const navigate = useNavigate()
  const sync = () => mutate(undefined, {
    onSuccess: (done) => setMessage(summary(done)),
    onError: () => setMessage('불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.'),
  })
  // 연결이 끊기면 관리 창이 먼저 사라지므로 결과는 여기에서 받는다.
  const end = () => disconnect.mutate(undefined, {
    onSuccess: ({ revoked }) => {
      const text = revoked ? '연결을 끊고 불러온 기록을 지웠어요.' : '불러온 기록과 토큰을 지웠어요. solved.ac에는 알리지 못했으니 solved.ac 설정에서도 이 앱의 연결을 끊어 주세요.'
      if (revoked) notify(text)
      setMessage(text)
      setOpen(null)
    },
  })
  const data = account.data
  useEffect(() => {
    if (!data || started.current || busy) return
    started.current = true
    // 방문 기록에 남으면 새로고침할 때마다 저절로 불러온다.
    if (connected) void navigate('.', { replace: true, state: { filter: 'coding' } })
    if (connected || (data.autoSync && Date.now() - Date.parse(data.syncedAt ?? '1970-01-01') > AUTO_MS)) sync()
  })

  return (
    <div className="mt-5 border-y border-line py-4">
      {data ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1 basis-56">
            <p className="font-semibold [overflow-wrap:anywhere]">{data.handle}, {tierName(data.tier)}</p>
            <p className="text-caption text-muted">{[
              data.rating !== null && `레이팅 ${data.rating.toLocaleString('ko-KR')}`, data.solvedCount !== null && `solved.ac에서 ${data.solvedCount.toLocaleString('ko-KR')}문제 해결`,
            ].filter(Boolean).join(', ')}</p>
            <p className="text-caption text-muted">{data.syncedAt ? `마지막 동기화 ${when(data.syncedAt)}` : '아직 기록을 끝까지 불러오지 못했어요'}{data.autoSync ? ', 자동 동기화 켜짐' : ''}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy} onClick={sync}><RefreshCw size={18} />{busy ? '불러오는 중이에요' : '지금 동기화'}</Button>
            <Button variant="quiet" className="!px-3" onClick={() => setOpen('manage')}>연결 관리</Button>
          </div>
        </div>
      ) : account.isError ? (
        <p>solved.ac 연결 상태를 확인하지 못했어요. <button type="button" className="underline underline-offset-4" onClick={() => void account.refetch()}>다시 확인하기</button></p>
      ) : account.isPending ? <p className="text-muted">solved.ac 연결 상태를 확인하고 있어요.</p> : (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1 basis-56">
            <p className="font-semibold">solved.ac 연결 안 됨</p>
            <p className="text-caption text-muted">{isMock ? '예시에서는 연결할 수 없어요. 로그인한 뒤에 연결할 수 있어요.' : '연결하면 티어에 맞춰 추천하고, 이미 푼 문제를 빼요. 연결하지 않아도 추천받을 수 있어요.'}</p>
          </div>
          {!isMock && <Button variant="outline" onClick={() => setOpen('connect')}>solved.ac 연결</Button>}
        </div>
      )}
      <p role="status" className={message ? 'mt-3 text-caption' : 'sr-only'}>{message}</p>
      {open === 'manage' && data && <Manage account={data} ending={disconnect.isPending} onEnd={end} onClose={() => setOpen(null)} />}
      {open === 'connect' && !data && <Connect onClose={() => setOpen(null)} />}
    </div>
  )
}

const AutoSync = ({ checked, onChange }: { checked: boolean; onChange: (on: boolean) => void }) => (
  <div className="flex items-center justify-between gap-5 border-y border-line py-3.5">
    <div className="min-w-0"><p className="font-medium">자동 동기화</p><p className="text-caption text-muted">코딩테스트 화면을 열 때 새 기록을 불러와요. 끄면 직접 누를 때만 불러와요.</p></div>
    <Switch label="자동 동기화" checked={checked} onChange={onChange} />
  </div>
)
const privacy = <Link to={routes.privacy.path} className="underline underline-offset-4">개인정보 처리방침</Link>

function Connect({ onClose }: { onClose: () => void }) {
  const start = useStartSolved()
  const [auto, setAuto] = useState(false)
  const [problem, setProblem] = useState<string>()
  const go = () => start.mutate({ redirectUri: `${window.location.origin}${SOLVED_CALLBACK}`, autoSync: auto }, {
    onSuccess: ({ reason, url }) => { if (url) window.location.assign(url); else setProblem(solvedReasons[reason ?? 'unavailable']) },
    onError: () => setProblem('연결을 시작하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.'),
  })
  return (
    <Sheet title="solved.ac 연결" onClose={onClose}>
      <div className="space-y-6">
        <p>solved.ac의 동의 화면으로 이동해요. 비밀번호는 이 서비스에 전달되지 않아요.</p>
        <section>
          <h3 className="border-b border-ink pb-2 font-medium">불러오는 것</h3>
          <ul className="list-disc space-y-1 pt-3 pl-5">
            <li>사용자 ID, 티어, 레이팅, 해결한 문제 수</li>
            <li>유형별로 푼 문제 수</li>
            <li>푼 문제와 날짜</li>
          </ul>
          <p className="mt-3 text-caption text-muted">난이도를 맞추고, 푼 문제를 추천에서 빼고, 오늘 목표와 일정 완료에 반영하는 데만 써요. solved.ac에는 아무것도 쓰지 않아요.</p>
        </section>
        <AutoSync checked={auto} onChange={setAuto} />
        <p className="text-caption text-muted">연결은 언제든 끊을 수 있고, 끊으면 불러온 기록을 지워요. 자세한 내용은 {privacy}에 있어요.</p>
        {problem && <p role="alert" className="text-danger">{problem}</p>}
        <Button size="lg" className="w-full" disabled={start.isPending} onClick={go}>동의하고 solved.ac로 이동하기</Button>
      </div>
    </Sheet>
  )
}

function Manage({ account, ending, onEnd, onClose }: { account: SolvedAccount; ending: boolean; onEnd: () => void; onClose: () => void }) {
  const auto = useSolvedAutoSync()
  const [asking, setAsking] = useState(false)
  return (
    <Sheet title="solved.ac 연결 관리" onClose={onClose}>
      <div className="space-y-6">
        <div><p className="text-item font-semibold [overflow-wrap:anywhere]">{account.handle}</p><p className="text-muted">{tierName(account.tier)}</p></div>
        <AutoSync checked={auto.isPending ? auto.variables : account.autoSync} onChange={(on) => auto.mutate(on)} />
        <p className="text-caption text-muted">불러오는 정보와 지우는 방법은 {privacy}에 있어요.</p>
        {asking ? (
          <div role="group" aria-label="연결 끊기 확인" className="border-t border-ink pt-5">
            <p>티어, 해결한 문제 수, 불러온 풀이 기록과 토큰을 지워요. 일정과 완료 표시, 직접 적은 풀이 결과, 공부 시간은 남아요.</p>
            <p className="mt-2 text-muted">밖에서 푼 문제는 목표를 채운 날에서도 빠져요. 다시 연결하면 기록을 다시 불러와요.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button autoFocus variant="outline" onClick={() => setAsking(false)}>그대로 두기</Button>
              <Button className="!bg-danger" disabled={ending} onClick={onEnd}>연결 끊고 지우기</Button>
            </div>
          </div>
        ) : <Button variant="quiet" className="-ml-3 !px-3 !text-danger" onClick={() => setAsking(true)}>연결 끊기</Button>}
      </div>
    </Sheet>
  )
}
