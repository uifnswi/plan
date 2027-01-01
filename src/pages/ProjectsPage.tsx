import { Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { routes } from '@/app/routes'
import { Button, ButtonLink } from '@/components/Button'
import { DatePicker } from '@/components/DatePicker'
import { Field, TextInput } from '@/components/Field'
import { Sheet } from '@/components/Sheet'
import { SubjectShape } from '@/components/SubjectShape'
import { useActiveProject, useArchiveProject, useCreateProject, useDeleteProject, useProjects, useSubjects, useSwitchProject, useToday, useUpdateProject } from '@/data/hooks'
import type { Project } from '@/data/types'
import { PermanentDelete } from '@/features/goals/PermanentDelete'
import { useTimer } from '@/features/timer/TimerProvider'
import { addDays, daysBetween, shortDate } from '@/lib/date'
import { notify } from '@/lib/notify'

const period = (p: Project) => `${p.startDate.slice(0, 4)}년 ${shortDate(p.startDate)}~${shortDate(p.endDate)}`

export function ProjectsPage() {
  const today = useToday()
  const current = useActiveProject()
  const projects = useProjects()
  const { subjects } = useSubjects()
  const change = useSwitchProject()
  const archive = useArchiveProject()
  const timer = useTimer()
  const [editing, setEditing] = useState<Project | 'new' | null>(null)
  const finished = current.status === 'completed'
  const span = daysBetween(current.startDate, current.endDate) + 1
  const elapsed = Math.min(Math.max(daysBetween(current.startDate, today) + 1, 0), span)
  const active = projects.filter((p) => p.status === 'active' && p.id !== current.id)
  const completed = projects.filter((p) => p.status === 'completed' && p.id !== current.id)

  const setArchived = (p: Project, archived: boolean) => {
    // 계정 모드에서는 보관하는 순간 서버가 재던 타이머를 멈춘다.
    if (archived && import.meta.env.VITE_DATA_SOURCE !== 'supabase') timer.pause()
    archive.mutate({ id: p.id, archived }, { onSuccess: () => notify(archived ? '프로젝트를 보관했어요. 기록은 그대로 남아 있어요.' : '프로젝트를 다시 활성화했어요') })
  }

  const list = (title: string, items: Project[], action: string) => items.length > 0 && (
    <section className="mt-16">
      <h2 className="border-b border-ink pb-4 text-heading font-semibold">{title}</h2>
      <ul>
        {items.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-4 border-b border-line py-5">
            <div className="min-w-0 flex-1 basis-60"><p className="text-item font-semibold">{p.name}</p><p className="text-muted">{period(p)}, {daysBetween(p.startDate, p.endDate) + 1}일</p></div>
            <div className="flex flex-wrap gap-2">
              {p.status === 'completed' && <Button variant="outline" aria-label={`${p.name} 다시 활성화`} disabled={archive.isPending} onClick={() => setArchived(p, false)}>다시 활성화</Button>}
              <Button variant="outline" aria-label={`${p.name} ${action}`} onClick={() => { timer.pause(); change.mutate(p.id, { onSuccess: () => { notify(`${p.name}(으)로 바꿨어요`); window.scrollTo(0, 0) } }) }}>{action}</Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )

  return (
    <div className="pt-2 md:pt-6">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="max-w-4xl">
          <p className="text-muted">{finished ? '보관한 프로젝트' : '지금 하는 프로젝트'}</p>
          <h1 className="mt-1 text-title font-semibold">{current.name}</h1>
          <p className="mt-3 text-item">{period(current)}, {span}일 중 {elapsed}일째</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button variant="outline" aria-label={`${current.name} 수정`} onClick={() => setEditing(current)}>수정</Button>
            <Button
              variant="outline" disabled={archive.isPending}
              onClick={() => setArchived(current, !finished)}
            >{finished ? '다시 활성화' : '프로젝트 보관하기'}</Button>
          </div>
          <p className="mt-3 text-caption text-muted">{finished ? '새 일정, 자동 재조정, 알림에서 빠져 있어요. 기록은 모두 남아 있어요.' : '공부를 마쳤다면 보관해 주세요. 새 일정과 알림에서 빠지고 기록은 모두 남아요.'}</p>
        </div>
        <Button onClick={() => setEditing('new')}><Plus size={19} />프로젝트 만들기</Button>
      </div>
      <div className="relative mt-10 h-5 rounded-full border border-ink" role="img" aria-label={`기간의 ${Math.round((elapsed / span) * 100)}%가 지남`}>
        <span className="absolute inset-y-0 left-0 rounded-full bg-ink" style={{ width: `${(elapsed / span) * 100}%` }} />
      </div>
      {subjects.length ? (
        <ul className="mt-10 grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:grid-cols-5">
          {subjects.map((s) => (
            <li key={s.id}>
              <SubjectShape shape={s.shape} color={s.color} fill={s.progress} size={88} stroke={1.75} />
              <p className="mt-3 font-semibold">{s.name}</p>
              <p className="text-muted">{s.goal}</p>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-10"><p className="mb-4 text-item">아직 과목이 없어요. 목표를 먼저 정해 주세요.</p><ButtonLink to={routes.goals.path} variant="outline">과목 추가하러 가기</ButtonLink></div>
      )}
      {list('다른 진행 중인 프로젝트', active, '전환하기')}
      {list('보관한 프로젝트', completed, '열어 보기')}
      {editing && <ProjectEditor project={editing === 'new' ? undefined : editing} today={today} only={projects.length < 2} onClose={() => setEditing(null)} />}
    </div>
  )
}

function ProjectEditor({ project, today, only, onClose }: { project?: Project; today: string; /** 하나뿐이라 지울 수 없음 */ only: boolean; onClose: () => void }) {
  const create = useCreateProject()
  const update = useUpdateProject()
  const remove = useDeleteProject()
  const change = useSwitchProject()
  const timer = useTimer()
  const navigate = useNavigate()
  const [start, setStart] = useState(project?.startDate ?? today)
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const input = { name: String(f.get('name')).trim(), startDate: start, endDate: String(f.get('endDate')) }
    if (project) return update.mutate({ id: project.id, patch: input }, { onSuccess: () => { notify('프로젝트를 저장했어요'); onClose() } })
    create.mutate(input, {
      onSuccess: async (p) => {
        timer.pause()
        await change.mutateAsync(p.id)
        notify('프로젝트를 만들었어요. 과목을 추가해 주세요.')
        navigate(routes.goals.path)
      },
    })
  }
  return (
    <Sheet title={project ? '프로젝트 수정' : '프로젝트 만들기'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-5">
        <Field label="이름"><TextInput name="name" required defaultValue={project?.name} placeholder="예: 2027 1학기 자격증 준비" /></Field>
        <Field label="시작하는 날"><DatePicker required value={start} onChange={setStart} /></Field>
        <Field label="끝나는 날" hint={project && '기간을 줄여도 기간 밖의 일정은 지워지지 않아요.'}><DatePicker name="endDate" required min={addDays(start, 1)} minMessage="시작하는 날보다 뒤의 날짜를 골라 주세요." defaultValue={project?.endDate} /></Field>
        <Button type="submit" size="lg" className="w-full" disabled={create.isPending || update.isPending}>{project ? '저장하기' : '만들기'}</Button>
      </form>
      {project && !only && (
        <div className="mt-6">
          <PermanentDelete
            kind="프로젝트" name={project.name} archived={project.status === 'completed'} pending={remove.isPending}
            onDelete={() => { timer.pause(); remove.mutate(project.id, { onSuccess: () => { notify('프로젝트를 영구 삭제했어요'); onClose() } }) }}
          />
        </div>
      )}
    </Sheet>
  )
}
