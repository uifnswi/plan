import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/Button'
import { Field, TextInput } from '@/components/Field'
import { useDeletionScope } from '@/data/hooks'
import { duration } from '@/lib/date'

const WORD = '영구 삭제'

interface Props {
  kind: '프로젝트' | '과목'
  name: string
  /** 과목만 지울 때 */
  subjectId?: string
  archived: boolean
  pending: boolean
  onDelete: () => void
}

/** 과목이나 프로젝트를 기록까지 지운다. 사라지는 것을 개수로 보여 주고, 확인하는 말을 적어야 지울 수 있다. */
export function PermanentDelete(props: Props) {
  const [asking, setAsking] = useState(false)
  if (!asking) return <Button variant="quiet" className="-ml-3 !text-danger" onClick={() => setAsking(true)}><Trash2 size={18} />{props.kind} 영구 삭제</Button>
  return <Confirm {...props} onCancel={() => setAsking(false)} />
}

function Confirm({ kind, name, subjectId, archived, pending, onDelete, onCancel }: Props & { onCancel: () => void }) {
  const { data: scope, isFetching, isError, refetch } = useDeletionScope(subjectId)
  const [typed, setTyped] = useState('')
  const rows = scope && [
    ...(subjectId ? [] : [['과목과 목표', `${scope.subjects}개`]]),
    ['일정', `${scope.tasks}개`],
    ['공부 시간과 타이머 기록', duration(scope.studiedSeconds / 60)],
    ['자료와 학습 진도', `${scope.materials}개`],
    ['올린 파일', `${scope.files}개`],
    ...(subjectId ? [] : [['코딩테스트 문제와 풀이 기록', `${scope.problems}개`]]),
  ]
  return (
    <form
      aria-label={`${kind} 영구 삭제 확인`} className="border-t border-ink pt-5"
      onSubmit={(e) => { e.preventDefault(); if (scope && !isFetching && !pending && typed.trim() === WORD) onDelete() }}
    >
      <p className="font-semibold break-words">{name}에서 아래 내용이 모두 사라져요</p>
      {isFetching ? <p className="py-4 text-muted">지워지는 내용을 세는 중이에요.</p>
        : isError || !rows ? <div className="py-4"><p className="mb-3">지워지는 내용을 확인하지 못해 삭제할 수 없어요.</p><Button variant="outline" onClick={() => void refetch()}>다시 확인하기</Button></div>
        : <dl className="mt-3 border-t border-line">{rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 border-b border-line py-2.5"><dt>{label}</dt><dd className="shrink-0 font-semibold">{value}</dd></div>
          ))}</dl>}
      <p className="mt-4 mb-5 text-muted">
        리포트에서도 빠지고, 되돌릴 수 없어요.{subjectId && ' 백준 문제는 프로젝트에 남아요.'}{!archived && ' 기록을 남기려면 삭제하지 말고 보관해 주세요.'}
      </p>
      <Field label={`계속하려면 ‘${WORD}’라고 적어 주세요`}><TextInput value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></Field>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button autoFocus variant="outline" onClick={onCancel}>그대로 두기</Button>
        <Button type="submit" className="!bg-danger" disabled={!scope || isFetching || pending || typed.trim() !== WORD}>영구 삭제하기</Button>
      </div>
    </form>
  )
}
