import { useMutation } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { Button } from '@/components/Button'
import { DatePicker } from '@/components/DatePicker'
import { Field, TextInput } from '@/components/Field'
import { isMock, repository } from '@/data'
import { useAccountState, useProjects, useSupabaseProjectBootstrap, useToday } from '@/data/hooks'
import { addDays } from '@/lib/date'
import { routes } from './routes'
import { OfflineGate } from './OfflineGate'
import { Loading } from './Loading'
import { loadToday } from './loadToday'

export function AccountGate({ children }: { children: ReactNode }) {
  return isMock ? children : <RequireAccount>{children}</RequireAccount>
}

function RequireAccount({ children }: { children: ReactNode }) {
  const { data: account, error } = useAccountState()
  const { pathname } = useLocation()
  useEffect(() => {
    if (account && pathname === routes.today.path) void loadToday().catch(() => {})
  }, [account, pathname])
  if (account === undefined) {
    if (error) throw error
    return <Loading />
  }
  if (!account) return <Navigate to={routes.login.path} replace />
  const project = import.meta.env.VITE_DATA_SOURCE === 'supabase'
    ? <RequireSupabaseProject>{children}</RequireSupabaseProject>
    : <RequireProject>{children}</RequireProject>
  return account.id ? <OfflineGate key={account.id} id={account.id}>{project}</OfflineGate> : project
}

function RequireSupabaseProject({ children }: { children: ReactNode }) {
  const projects = useSupabaseProjectBootstrap()
  if (!projects) return <Loading />
  return projects.length ? children : <FirstProject />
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
    onSuccess: async (project, _input, _result, { client }) => {
      client.setQueryData(['project', 'current'], project)
      await client.invalidateQueries({ queryKey: ['projects'] })
    },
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
