import { isSuccess, typeRecords, type TypeRecord } from '@/data/coding'
import type { BaekjoonProblem, ColorToken, ProblemAttempt } from '@/data/types'
import { colorVar } from '@/lib/colors'

/** 유형마다 푼 수와 성공률. 막대는 성공률이고, 유형은 이름으로 구분한다. */
export function TypeList({ records, color }: { records: TypeRecord[]; color?: ColorToken }) {
  return (
    <ul>
      {records.map((r) => {
        const rate = Math.round((r.succeeded / r.tried) * 100)
        return (
          <li key={r.key} className="border-b border-line py-3">
            <div className="flex justify-between gap-3"><p className="min-w-0 font-medium">{r.name}</p><p className="shrink-0">{rate}%</p></div>
            <div className="mt-2 h-2 bg-line"><div className="h-full border-r-2 border-ink" style={{ width: `${rate}%`, background: color ? colorVar(color) : 'var(--color-ink)', visibility: rate ? 'visible' : 'hidden' }} /></div>
            <p className="mt-1.5 text-caption text-muted">{r.tried}번 풀어 {r.succeeded}번 성공</p>
          </li>
        )
      })}
    </ul>
  )
}

export function TypeRecords({ problems, attempts, color }: { problems: BaekjoonProblem[]; attempts: ProblemAttempt[]; color?: ColorToken }) {
  if (!attempts.length) return null
  const records = typeRecords(problems, attempts)
  const succeeded = attempts.filter((a) => isSuccess(a.result)).length
  return (
    <section aria-labelledby="type-records" className="mt-10">
      <h3 id="type-records" className="border-b border-ink pb-3 text-item font-semibold">유형별 기록</h3>
      <p className="mt-3">모두 {attempts.length}번 풀어 {succeeded}번 성공했어요.</p>
      <div className="grid gap-x-14 md:grid-cols-2">
        <TypeList records={records.filter((_, i) => i % 2 === 0)} color={color} />
        <TypeList records={records.filter((_, i) => i % 2 === 1)} color={color} />
      </div>
      <p className="mt-3 text-caption text-muted">혼자 풀었거나 힌트만 본 풀이를 성공으로 세요. 한 문제에 유형이 여럿이면 모두에 세요.</p>
    </section>
  )
}
