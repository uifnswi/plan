import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/Button'
import { DeleteButton } from '@/components/DeleteButton'
import { Field, TextInput } from '@/components/Field'
import { Sheet } from '@/components/Sheet'
import { useActiveProject, useToday, useUpdateProject } from '@/data/hooks'
import { deleteBaekjoonProblem, listBaekjoonProblems, saveBaekjoonProblem } from '@/data/supabaseRepository'
import type { BaekjoonProblem } from '@/data/types'
import { notify } from '@/lib/notify'

export function BaekjoonProblems() {
  const project = useActiveProject()
  const today = useToday()
  const client = useQueryClient()
  const updateProject = useUpdateProject()
  const [editing, edit] = useState<BaekjoonProblem | 'new' | null>(null)
  const [unsolvedOnly, setUnsolvedOnly] = useState(false)
  const key = ['baekjoon', project.id]
  const { data: problems, isPending, isError, refetch } = useQuery({ queryKey: key, queryFn: () => listBaekjoonProblems(project.id) })
  const refresh = async () => { await client.invalidateQueries({ queryKey: key }) }
  const update = useMutation({
    mutationFn: (input: { data: Parameters<typeof saveBaekjoonProblem>[1]; number?: number }) =>
      saveBaekjoonProblem(project.id, input.data, input.number),
    onSuccess: refresh,
    onError: () => notify('문제를 저장하지 못했어요. 이미 등록한 번호인지 확인해 주세요.'),
  })
  const remove = useMutation({
    mutationFn: (number: number) => deleteBaekjoonProblem(project.id, number),
    onSuccess: refresh,
    onError: () => notify('문제를 삭제하지 못했어요.'),
  })
  const current = editing === 'new' ? undefined : editing
  const goal = project.dailyProblemMinimum ?? 0
  return (
    <section className="mt-12 border-t border-ink pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-heading font-semibold">백준 문제</h2>
        <Button onClick={() => edit('new')}>문제 등록</Button>
      </div>
      <form key={`${project.id}-${goal}`} className="mt-5 flex max-w-sm items-end gap-2" onSubmit={(event) => {
        event.preventDefault()
        const count = Number(new FormData(event.currentTarget).get('minimum'))
        updateProject.mutate({ id: project.id, patch: { dailyProblemMinimum: count } })
      }}>
        <Field label="하루 최소 풀이 문제 수"><TextInput name="minimum" type="number" min={0} max={100} required defaultValue={goal} /></Field>
        <Button variant="outline" type="submit" disabled={updateProject.isPending}>저장</Button>
      </form>
      {isPending && <p className="mt-4 text-muted">문제를 불러오는 중이에요.</p>}
      {isError && <Button variant="outline" className="mt-4" onClick={() => void refetch()}>문제 목록 다시 불러오기</Button>}
      {problems && <>
        <p className="mt-4 text-muted">오늘 {problems.filter((p) => p.solvedOn === today).length}문제{goal > 0 && ` / 목표 ${goal}문제`} · 전체 {problems.filter((p) => p.solvedOn).length}/{problems.length}문제 완료</p>
        <label className="mt-3 flex items-center gap-2"><input type="checkbox" checked={unsolvedOnly} onChange={(event) => setUnsolvedOnly(event.target.checked)} />미풀이만 보기</label>
        {!problems.length && <p className="mt-3 text-muted">등록한 문제가 없어요.</p>}
        <ul className="mt-3">
          {problems.filter((p) => !unsolvedOnly || !p.solvedOn).map((problem) => (
            <li key={problem.number} className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-3">
              <div>
                <a href={problem.url} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-4">{problem.number}번 {problem.title}</a>
                <p className="text-caption text-muted">{problem.difficulty} · {problem.category}</p>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" aria-pressed={Boolean(problem.solvedOn)} disabled={update.isPending} onClick={() =>
                  update.mutate({ number: problem.number, data: { solvedOn: problem.solvedOn ? null : today } })}>{problem.solvedOn ? '풀이 완료' : '완료로 표시'}</Button>
                <Button variant="quiet" onClick={() => edit(problem)}>수정</Button>
              </div>
            </li>
          ))}
        </ul>
      </>}
      {editing && <Sheet title={current ? '백준 문제 수정' : '백준 문제 등록'} onClose={() => edit(null)}>
        <form className="space-y-4" onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          const read = (key: string) => String(form.get(key) ?? '').trim()
          update.mutate({ number: current?.number, data: {
            number: current?.number ?? Number(form.get('number')),
            title: read('title'), difficulty: read('difficulty'), category: read('category'),
          } }, { onSuccess: () => edit(null) })
        }}>
          <Field label="문제 번호"><TextInput name="number" type="number" min={1} max={999999999} required readOnly={Boolean(current)} defaultValue={current?.number} /></Field>
          <Field label="제목"><TextInput name="title" required maxLength={300} defaultValue={current?.title} /></Field>
          <Field label="난이도"><TextInput name="difficulty" required maxLength={60} placeholder="예: 실버 III" defaultValue={current?.difficulty} /></Field>
          <Field label="유형"><TextInput name="category" required maxLength={120} placeholder="예: 그래프 탐색" defaultValue={current?.category} /></Field>
          <Button type="submit" className="w-full" disabled={update.isPending}>저장</Button>
        </form>
        {current && <DeleteButton label="문제 삭제" warning="이 문제와 풀이 상태를 삭제해요." pending={remove.isPending}
          onDelete={() => remove.mutate(current.number, { onSuccess: () => edit(null) })} />}
      </Sheet>}
    </section>
  )
}
