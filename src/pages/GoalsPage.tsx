import { Plus } from 'lucide-react'
import { useState } from 'react'
import { routes } from '@/app/routes'
import { Button, ButtonLink } from '@/components/Button'
import { SubjectShape } from '@/components/SubjectShape'
import { useArchiveSubject, useSubjects, useToday, useWeeklyFrequency } from '@/data/hooks'
import type { Subject } from '@/data/types'
import { StudyWeek, frequencyText } from '@/features/goals/StudyWeek'
import { SubjectEditor, priorityLabel } from '@/features/goals/SubjectEditor'
import { dDay, shortDate } from '@/lib/date'
import { notify } from '@/lib/notify'

export function GoalsPage() {
  const { subjects, archived } = useSubjects()
  const archive = useArchiveSubject()
  const today = useToday()
  const frequency = useWeeklyFrequency()
  const [editing, setEditing] = useState<Subject | 'new' | null>(null)
  const sorted = [...subjects].sort((a, b) => a.priority - b.priority)

  return (
    <div className="pt-2 md:pt-6">
      <div className="flex items-end justify-between gap-4">
        <h1 className="text-title font-semibold">목표</h1>
        <Button onClick={() => setEditing('new')}><Plus size={19} />과목 추가</Button>
      </div>
      {subjects.length === 0 && (
        <div className="mt-10 border-t border-ink pt-8">
          <p className="text-heading font-semibold">{archived.length ? '지금 공부하는 과목이 없어요' : '첫 과목을 추가해 주세요'}</p>
          <p className="mt-2 text-muted">현재 실력과 목표를 적어 두면 그에 맞춰 계획을 세울 수 있어요.</p>
        </div>
      )}
      <ul className="mt-8 border-t border-ink md:mt-12">
        {sorted.map((s) => {
          const week = frequency.find((f) => f.subjectId === s.id)
          return (
          <li key={s.id} className="grid gap-x-10 gap-y-5 border-b border-line py-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_auto] lg:items-center">
            <div className="flex items-center gap-5">
              <SubjectShape shape={s.shape} color={s.color} fill={s.progress} size={92} stroke={1.75} className="max-md:size-18" />
              <div className="min-w-0">
                <h2 className="font-medium">{s.name}</h2>
                <p className="text-[1.75rem] leading-tight font-semibold tracking-tight md:text-[2.25rem]">{s.goal}</p>
                <p className="mt-1 text-muted">지금은 {s.currentLevel}</p>
              </div>
            </div>
            <dl className="grid grid-cols-3 gap-4">
              <div>
                <dt className="text-caption text-muted">시험일</dt>
                <dd className="mt-0.5 font-medium">{s.examDate ? <>{shortDate(s.examDate)}<span className="block">{dDay(today, s.examDate)}</span></> : '아직 없음'}</dd>
              </div>
              <div><dt className="text-caption text-muted">우선순위</dt><dd className="mt-0.5 font-medium">{priorityLabel[s.priority]}</dd></div>
              <div><dt className="text-caption text-muted">최소 빈도</dt><dd className="mt-0.5 font-medium">{week ? frequencyText(s, week) : s.minimumFrequency}</dd></div>
              {week && <div className="col-span-3"><dt className="text-caption text-muted">이번 주에 공부한 날</dt><dd className="mt-2"><StudyWeek subject={s} week={week} /></dd></div>}
              {s.note && <div className="col-span-3"><dt className="text-caption text-muted">추가 요구사항</dt><dd className="mt-0.5">{s.note}</dd></div>}
            </dl>
            <Button variant="outline" aria-label={`${s.name} 목표 수정`} onClick={() => setEditing(s)} className="justify-self-start">수정</Button>
          </li>
          )
        })}
      </ul>
      {archived.length > 0 && (
        <section aria-labelledby="archived" className="mt-20">
          <h2 id="archived" className="border-b border-ink pb-4 text-heading font-semibold">보관한 과목</h2>
          <ul>
            {archived.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-line py-5">
                <div className="flex min-w-0 flex-1 basis-60 items-center gap-4">
                  <SubjectShape shape={s.shape} color={s.color} fill={s.progress} size={48} className="shrink-0" />
                  <div className="min-w-0"><h3 className="text-item font-semibold">{s.name}</h3><p className="text-muted">{s.goal}</p></div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" aria-label={`${s.name} 다시 활성화`} disabled={archive.isPending} onClick={() => archive.mutate({ id: s.id, archived: false }, { onSuccess: () => notify('과목을 다시 활성화했어요') })}>다시 활성화</Button>
                  <ButtonLink variant="outline" to={routes.library.path} state={{ archived: true }} aria-label={`${s.name} 자료 보기`}>자료 보기</ButtonLink>
                  <Button variant="quiet" aria-label={`${s.name} 목표 수정`} onClick={() => setEditing(s)}>수정</Button>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-caption text-muted">공부한 시간은 리포트에 그대로 더해져요. 지난 일정은 캘린더의 ‘보관한 과목’에서 볼 수 있어요.</p>
        </section>
      )}
      {editing && <SubjectEditor subject={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
