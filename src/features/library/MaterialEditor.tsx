import { Plus, X } from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/Button'
import { DeleteButton } from '@/components/DeleteButton'
import { Field, TextInput } from '@/components/Field'
import { FilterTabs } from '@/components/FilterTabs'
import { Select } from '@/components/Select'
import { Sheet } from '@/components/Sheet'
import { SubjectShape } from '@/components/SubjectShape'
import { isMock } from '@/data'
import { useDeleteMaterial, useSaveMaterial, useSubjects } from '@/data/hooks'
import { lookupResourceMetadata } from '@/data/supabaseRepository'
import type { Material, MaterialContent, MaterialKind, MaterialSection } from '@/data/types'
import { notify } from '@/lib/notify'

const kinds: Record<MaterialKind, { label: string; unit: string }> = {
  textbook: { label: '교재', unit: '쪽' },
  workbook: { label: '문제집', unit: '쪽' },
  youtube: { label: '유튜브 재생목록', unit: '강' },
  course: { label: '인터넷 강의', unit: '강' },
  coding: { label: '코딩테스트 문제', unit: '문제' },
  custom: { label: '직접 만든 자료', unit: '개' },
}
type ContentType = MaterialContent['type'] | 'none'
const contentOptions: { value: ContentType; label: string }[] = [
  { value: 'none', label: '없음' }, { value: 'file', label: '파일' }, { value: 'link', label: '링크' },
]
const readable = (file: File) => file.type === 'application/pdf' || file.type.startsWith('image/')
const emptyRow = (): MaterialSection => ({ id: crypto.randomUUID(), title: '', range: '', done: false })

/** 자료 추가와 수정에 함께 쓴다. */
export function MaterialEditor({ material, onClose, onSaved }: { material?: Material; onClose: () => void; onSaved: (m: Material) => void }) {
  const { subjects } = useSubjects()
  const save = useSaveMaterial()
  const remove = useDeleteMaterial()
  const [kind, setKind] = useState<MaterialKind>(material?.kind ?? 'textbook')
  const [unit, setUnit] = useState(material?.unit ?? kinds.textbook.unit)
  const [rows, setRows] = useState<MaterialSection[]>(() => (material?.sections.length ? material.sections : [emptyRow()]))
  const old = material?.content ?? null
  const [contentType, setContentType] = useState<ContentType>(old?.type ?? 'none')
  const [file, setFile] = useState<File>()
  const [title, setTitle] = useState(material?.title ?? '')
  const [url, setUrl] = useState(old?.type === 'link' ? old.url : '')
  const [isbn, setIsbn] = useState('')
  const [totalUnits, setTotalUnits] = useState(String(material?.total ?? ''))
  const [source, setSource] = useState(material?.source ?? '')
  const lookup = useMutation({ mutationFn: lookupResourceMetadata })
  const bookLookup = kind === 'textbook' || kind === 'workbook'
  const lookupInput = bookLookup ? isbn : url
  const metadata = lookup.variables === lookupInput ? lookup.data : undefined
  const isReal = import.meta.env.VITE_DATA_SOURCE === 'supabase'
  function applyMetadata() {
    if (!metadata) return
    setTitle(metadata.title)
    setSource(metadata.source)
    const hasUnits = rows.some((row) => row.title.trim())
    if (metadata.total && !hasUnits) setTotalUnits(String(metadata.total))
    if (metadata.sections?.length && !hasUnits) {
      setRows(metadata.sections.map((row) => ({ ...emptyRow(), ...row })))
    }
    if (metadata.sections?.length && hasUnits) notify('기존 목차를 유지했어요.')
  }
  const edit = (id: string, patch: Partial<MaterialSection>) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)))

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const total = Number(f.get('total'))
    const content: MaterialContent | null =
      contentType === 'link' ? { type: 'link', url: String(f.get('url')).trim() } : contentType === 'file' && old?.type === 'file' ? old : null
    save.mutate({
      id: material?.id,
      file: contentType === 'file' ? file : undefined,
      input: {
        kind, unit: unit.trim(), content, total, title: String(f.get('title')).trim(), subjectId: String(f.get('subjectId')),
        source: source || kinds[kind].label,
        completed: Math.min(material?.completed ?? 0, total),
        sections: rows.filter((r) => r.title.trim()).map((r) => ({ ...r, title: r.title.trim(), range: r.range.trim() })),
      },
    }, { onSuccess: (m) => { notify(material ? '자료를 저장했어요' : '책장에 자료를 추가했어요'); onSaved(m); onClose() } })
  }

  return (
    <Sheet title={material ? '자료 수정' : '자료 추가'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-5">
        <Field label="종류"><Select value={kind} onChange={(k) => { setKind(k); setUnit(kinds[k].unit); setSource(''); lookup.reset() }} options={(Object.keys(kinds) as MaterialKind[]).map((k) => ({ value: k, label: kinds[k].label }))} /></Field>
        <Field label="이름"><TextInput name="title" required maxLength={isMock ? 20 : 300} value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
        <Field label="과목"><Select name="subjectId" defaultValue={material?.subjectId} options={subjects.map((s) => ({ value: s.id, label: s.name, icon: <SubjectShape shape={s.shape} color={s.color} fill={1} size={22} /> }))} /></Field>
        <fieldset>
          <legend className="font-medium">열어 볼 내용</legend>
          <FilterTabs label="내용 종류" options={contentOptions} value={contentType} onChange={setContentType} />
          {contentType === 'file' && (
            <div className="mt-2">
              {old?.type === 'file' && !file && <p className="mb-2 break-all">지금 파일: {old.name}</p>}
              <TextInput
                type="file" aria-label="PDF나 이미지 파일" accept="application/pdf,image/*" required={old?.type !== 'file'}
                className="py-1.5 !pl-1.5 file:mr-3 file:h-9 file:cursor-pointer file:rounded-lg file:border-0 file:bg-ink file:px-4 file:font-medium file:text-paper"
                onChange={(e) => {
                  const picked = e.target.files?.[0]
                  if (picked && !readable(picked)) { e.target.value = ''; setFile(undefined); notify('PDF나 이미지 파일만 넣을 수 있어요.') } else setFile(picked)
                }}
              />
              <p className="mt-1.5 text-caption text-muted">PDF나 이미지를 넣을 수 있어요.{isMock && ' 지금은 예시 버전이라 새로고침하면 파일이 사라져요. 파일은 이 기기 밖으로 나가지 않아요.'}</p>
            </div>
          )}
          {contentType === 'link' && (
            <div className="mt-2">
              <TextInput type="url" name="url" aria-label="링크 주소" required pattern="https?://.+" title="https://로 시작하는 주소를 넣어 주세요" placeholder="https://" value={url} disabled={lookup.isPending} onChange={(event) => { setUrl(event.target.value); setSource(''); lookup.reset() }} />
              <p className="mt-1.5 text-caption text-muted">유튜브 영상과 재생목록은 앱 안에서, 다른 사이트는 새 창에서 열려요.</p>
            </div>
          )}
        </fieldset>
        {isReal && (bookLookup || (kind === 'youtube' && contentType === 'link')) && (
          <div className="space-y-2">
            {bookLookup && <Field label="ISBN으로 교재 찾기"><TextInput value={isbn} maxLength={25} onChange={(event) => { setIsbn(event.target.value); lookup.reset() }} /></Field>}
            <Button type="button" variant="outline" disabled={!lookupInput.trim() || lookup.isPending}
              onClick={() => lookup.mutate(lookupInput)}>공개 자료 정보 조회</Button>
            {metadata && <div className="space-y-2 border-y border-line py-2">
              <p className="font-medium">{metadata.title}</p>
              <p className="break-all text-caption text-muted">출처 {metadata.source}</p>
              <p className="text-caption text-muted">{metadata.sections?.length ? `확인된 항목 ${metadata.sections.length}개` : '확인된 목차 또는 강의 항목이 없어요.'}{metadata.partial && ' · 일부 항목만 조회됐어요.'}</p>
              <Button type="button" variant="outline" onClick={applyMetadata}>편집 화면에 반영</Button>
            </div>}
            {lookup.isError && <p role="alert" className="text-danger">{lookup.error.message}</p>}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="전체 분량"><TextInput type="number" name="total" required min={1} inputMode="numeric" value={totalUnits} onChange={(event) => setTotalUnits(event.target.value)} /></Field>
          <Field label="단위"><TextInput required maxLength={4} value={unit} onChange={(e) => setUnit(e.target.value)} /></Field>
        </div>
        <fieldset>
          <legend className="mb-1.5 font-medium">목차</legend>
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={r.id} className="flex flex-wrap gap-2 sm:flex-nowrap">
                <TextInput aria-label={`${i + 1}번째 제목`} placeholder="제목" value={r.title} onChange={(e) => edit(r.id, { title: e.target.value })} />
                <TextInput aria-label={`${i + 1}번째 범위`} placeholder="범위" value={r.range} onChange={(e) => edit(r.id, { range: e.target.value })} className="!w-28 shrink-0" />
                {r.durationSeconds !== undefined && <TextInput type="number" min={0} aria-label={`${i + 1}번째 재생시간(초)`}
                  value={r.durationSeconds} onChange={(event) => edit(r.id, { durationSeconds: Number(event.target.value) })} className="!w-20 shrink-0" />}
                <Button variant="quiet" size="icon" aria-label={`${i + 1}번째 목차 삭제`} onClick={() => setRows(rows.filter((x) => x !== r))}><X size={18} /></Button>
              </div>
            ))}
          </div>
          <Button variant="quiet" className="mt-1 -ml-4" onClick={() => setRows([...rows, emptyRow()])}><Plus size={18} />목차 추가</Button>
        </fieldset>
        <Button type="submit" size="lg" className="w-full" disabled={save.isPending || lookup.isPending}>{material ? '저장하기' : '추가하기'}</Button>
        {material && (
          <DeleteButton
            label="자료 삭제" warning={`${material.title}의 ${old?.type === 'file' ? '진도와 목차, 넣은 파일이' : '진도와 목차가'} 모두 사라져요. 캘린더의 일정은 남아요.`} pending={remove.isPending}
            onDelete={() => remove.mutate(material.id, { onSuccess: () => { notify('자료를 삭제했어요'); onClose() } })}
          />
        )}
      </form>
    </Sheet>
  )
}
