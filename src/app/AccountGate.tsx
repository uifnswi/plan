import { useMutation } from '@tanstack/react-query'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Navigate } from 'react-router'
import { Button } from '@/components/Button'
import { DatePicker } from '@/components/DatePicker'
import { Field, TextInput } from '@/components/Field'
import { isMock, repository } from '@/data'
import { useAccount, useProjects, useToday } from '@/data/hooks'
import { addDays } from '@/lib/date'
import { routes } from './routes'
import { OfflineGate } from './OfflineGate'

export function AccountGate({ children }: { children: ReactNode }) {
  return isMock ? children : <RequireAccount>{children}</RequireAccount>
}

function RequireAccount({ children }: { children: ReactNode }) {
  const account = useAccount()
  if (!account) return <Navigate to={routes.login.path} replace />
  const project = <RequireProject>{children}</RequireProject>
  return account.id ? <OfflineGate key={account.id} id={account.id}>{project}</OfflineGate> : project
}

function RequireProject({ children }: { children: ReactNode }) {
  const projects = useProjects()
  return projects.length ? children : <FirstProject />
}

function FirstProject() {
  const today = useToday()
  const [start, setStart] = useState(today)
  const create = useMutation({
    mutationFn: repository.createProject,
    onSuccess: (_project, _input, _result, { client }) => client.invalidateQueries({ queryKey: ['projects'] }),
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    create.mutate({ name: String(form.get('name')).trim(), startDate: start, endDate: String(form.get('endDate')) })
  }
  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <h1 className="text-heading font-semibold">첫 프로젝트 만들기</h1>
      <form className="mt-6 space-y-5" onSubmit={submit}>
        <Field label="이름"><TextInput name="name" required maxLength={200} /></Field>
        <Field label="시작하는 날"><DatePicker required value={start} onChange={setStart} /></Field>
        <Field label="끝나는 날"><DatePicker name="endDate" required min={start} defaultValue={addDays(today, 30)} /></Field>
        <Button type="submit" className="w-full" disabled={create.isPending}>만들기</Button>
        {create.isError && <p role="alert" className="text-danger">프로젝트를 만들지 못했어요. 기간과 이름을 확인해 주세요.</p>}
      </form>
    </main>
  )
}
