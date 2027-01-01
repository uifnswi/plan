import { Plus } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { useLocation } from 'react-router'
import { routes } from '@/app/routes'
import { Button, ButtonLink } from '@/components/Button'
import { FilterTabs } from '@/components/FilterTabs'
import { useMaterials, useSubjects } from '@/data/hooks'
import type { Material } from '@/data/types'
import { MaterialDetail } from '@/features/library/MaterialDetail'
import { Loading } from '@/app/Loading'
import { StorageWarning } from '@/features/library/StorageStatus'
import { Spine } from '@/features/library/Spine'
import { BaekjoonProblems } from '@/features/library/BaekjoonProblems'

type Filter = 'all' | 'book' | 'video' | 'coding' | 'custom' | 'archived'
const MaterialEditor = lazy(() => import('@/features/library/MaterialEditor').then((m) => ({ default: m.MaterialEditor })))
const groups: Record<Filter, { label: string; kinds: Material['kind'][] }> = {
  all: { label: '전체', kinds: ['textbook', 'workbook', 'youtube', 'course', 'coding', 'custom'] },
  book: { label: '교재와 문제집', kinds: ['textbook', 'workbook'] },
  video: { label: '강의', kinds: ['youtube', 'course'] },
  coding: { label: '코딩테스트', kinds: ['coding'] },
  custom: { label: '내 자료', kinds: ['custom'] },
  archived: { label: '보관한 과목', kinds: ['textbook', 'workbook', 'youtube', 'course', 'coding', 'custom'] },
}
const options = (Object.keys(groups) as Filter[]).map((value) => ({ value, label: groups[value].label }))

export function LibraryPage() {
  const materials = useMaterials()
  const { subjects, archived, byId } = useSubjects()
  const [editing, setEditing] = useState<'new' | Material | null>(null)
  // 자료를 보다가 돌아오면 그 자료를 다시 펼친다.
  const from = useLocation().state as { selectedId?: string; archived?: boolean; filter?: Filter; connected?: boolean } | null
  const returned = from?.selectedId
  const isArchived = (m: Material) => archived.some((s) => s.id === m.subjectId)
  const [picked, setFilter] = useState<Filter>(from?.archived || materials.some((m) => m.id === returned && isArchived(m)) ? 'archived' : from?.filter ?? 'all')
  const filter = picked === 'archived' && !archived.length ? 'all' : picked
  const [selectedId, setSelectedId] = useState<string | null>(returned ?? null)
  const shown = materials.filter((m) => isArchived(m) === (filter === 'archived') && groups[filter].kinds.includes(m.kind))
  const shelf = (filter === 'archived' ? archived : subjects)
    .map((subject) => ({ subject, items: shown.filter((m) => m.subjectId === subject.id) }))
    .filter((group) => group.items.length > 0)
  const selected = shown.find((m) => m.id === selectedId) ?? shelf[0]?.items[0]

  return (
    <div className="pt-2 md:pt-6">
      <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
        <h1 className="text-title font-semibold">자료 {shown.length}개</h1>
        <div className="flex flex-col gap-2 md:items-end">
          <Button onClick={() => setEditing('new')} disabled={!subjects.length} className="self-start md:self-end"><Plus size={19} />자료 추가</Button>
          <FilterTabs label="자료 종류" options={options.filter((o) => o.value !== 'archived' || archived.length > 0)} value={filter} onChange={setFilter} />
        </div>
      </div>
      <StorageWarning />
      {filter === 'coding' && <Suspense fallback={<Loading />}><BaekjoonProblems connected={from?.connected === true} /></Suspense>}
      {shown.length === 0 && (filter !== 'coding' || !subjects.length) && (
        <div className="mt-12 border-t border-ink pt-8">
          <p className="text-heading font-semibold">{filter === 'archived' ? '보관한 과목에는 자료가 없어요' : materials.some((m) => !isArchived(m)) ? '이 종류의 자료가 없어요' : '책장이 비어 있어요'}</p>
          {filter !== 'archived' && <p className="mt-2 mb-5 text-muted">{subjects.length ? '공부할 교재나 강의를 추가해 주세요.' : '자료를 추가하려면 과목이 먼저 있어야 해요.'}</p>}
          {filter !== 'archived' && !subjects.length && <ButtonLink to={routes.goals.path} variant="outline">과목 추가하러 가기</ButtonLink>}
        </div>
      )}
      {shown.length > 0 && <><div className="-mx-5 mt-2 overflow-x-auto px-5 md:-mx-10 md:px-10">
        <div className={`flex w-max min-w-full gap-10 ${shelf.length > 2 ? 'justify-between' : 'gap-20'}`}>
          {shelf.map(({ subject, items }, i) => (
            <section key={subject.id} aria-label={subject.name} className="relative">
              {/* 선반은 화면 끝까지 이어지는 하나의 선이다 */}
              {i === 0 && <span aria-hidden="true" className="absolute top-[500px] left-0 h-0.5 w-[200vw] bg-ink" />}
              <div className="flex h-[500px] items-end gap-1.5">
                {items.map((m) => (
                  <Spine key={m.id} material={m} subject={subject} selected={m === selected} lean={m.kind === 'custom' && items.length > 1} onSelect={() => setSelectedId(m.id)} />
                ))}
              </div>
              {/* 긴 과목 이름이 책장을 넓히지 않도록 책 너비 안에서 줄을 바꾼다 */}
              <p className="mt-4 w-0 min-w-[max(100%,6rem)] font-semibold">{subject.name}</p>
            </section>
          ))}
        </div>
      </div>
      <p className="mt-3 text-caption text-muted">검은 책갈피가 내려온 만큼 공부했어요.</p></>}
      {selected && <div className="mt-14 md:mt-20"><MaterialDetail material={selected} subject={byId(selected.subjectId)} onEdit={() => setEditing(selected)} /></div>}
      {editing && <Suspense fallback={<Loading />}><MaterialEditor material={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSaved={(m) => { setFilter(isArchived(m) ? 'archived' : 'all'); setSelectedId(m.id) }} /></Suspense>}
    </div>
  )
}
