import { Button } from '@/components/Button'
import { SubjectShape } from '@/components/SubjectShape'
import { useResolveProposal, useSubjects } from '@/data/hooks'
import type { PlanProposal, TaskSlot } from '@/data/types'
import { dateParts, duration, shortDate } from '@/lib/date'
import { notify } from '@/lib/notify'

const when = (s: TaskSlot) => `${shortDate(s.date)} ${dateParts(s.date).weekday.slice(0, 1)}, ${s.startTime}`

export function ProposalReview({ proposal, onClose }: { proposal: PlanProposal; onClose: () => void }) {
  const { byId } = useSubjects()
  const resolve = useResolveProposal()
  const decide = (approved: boolean) =>
    resolve.mutate({ id: proposal.id, approved }, {
      onSuccess: () => { notify(approved ? '캘린더에 반영했어요' : '수정안을 취소했어요. 일정은 그대로예요.'); onClose() },
    })
  return (
    <section aria-labelledby="proposal" className="mt-12">
      <p className="text-muted">“{proposal.request}”</p>
      <h2 id="proposal" className="mt-1 text-heading font-semibold">{proposal.changes.length ? `일정 ${proposal.changes.length}개가 바뀌어요` : '바꿀 일정이 없어요'}</h2>
      <p className="mt-2">{proposal.summary}</p>
      {proposal.source === 'example' && <p className="mt-4 rounded-xl bg-butter px-4 py-3">AI의 답이 아니라 정해진 규칙으로 만든 예시예요. 승인하면 예시 일정에 실제로 반영돼요.</p>}
      {proposal.changes.length > 0 && (
        <table className="mt-6 w-full border-t border-ink text-left max-md:block">
          <thead className="text-caption text-muted max-md:sr-only"><tr><th className="py-3 font-medium">할 공부</th><th className="font-medium">지금</th><th className="font-medium">바뀐 뒤</th></tr></thead>
          <tbody className="max-md:block">
            {proposal.changes.map((c) => {
              const s = byId(c.subjectId)
              return (
                <tr key={c.id} className="border-t border-line max-md:grid max-md:grid-cols-2 max-md:gap-x-4 max-md:gap-y-2 max-md:py-4 md:[&>td]:py-4">
                  <td className="max-md:col-span-2">
                    <span className="flex items-center gap-3"><SubjectShape shape={s.shape} color={s.color} fill={1} size={30} className="shrink-0" /><span className="min-w-0"><span className="block font-semibold">{c.title}</span><span className="text-caption text-muted">{s.name}, {duration(c.after.plannedMinutes)}</span></span></span>
                  </td>
                  <td className="text-muted"><span className="block text-caption md:hidden">지금</span>{c.before ? <s className="decoration-1">{when(c.before)}</s> : '없던 일정'}</td>
                  <td className="font-semibold"><span className="block text-caption font-normal text-muted md:hidden">바뀐 뒤</span>{when(c.after)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <div className="mt-7 flex flex-wrap gap-2">
        {proposal.changes.length > 0 && <Button size="lg" disabled={resolve.isPending} onClick={() => decide(true)}>승인하고 반영하기</Button>}
        <Button size="lg" variant="outline" disabled={resolve.isPending} onClick={() => decide(false)}>취소</Button>
      </div>
    </section>
  )
}
