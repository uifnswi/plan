import { Plus, X } from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/Button'
import { DeleteButton } from '@/components/DeleteButton'
import { Field, TextInput } from '@/components/Field'
import { FilterTabs } from '@/components/FilterTabs'
import { Progress } from '@/components/Progress'
import { Select } from '@/components/Select'
import { Sheet } from '@/components/Sheet'
import { SubjectShape } from '@/components/SubjectShape'
import { isMock } from '@/data'
import { lookupCatalog, type Catalog } from '@/data/catalog'
import { FileError, serverRefusal } from '@/data/fileRules'
import { FileNotSaved, useDeleteMaterial, useSaveMaterial, useStorageUsage, useSubjects } from '@/data/hooks'
import type { Material, MaterialContent, MaterialKind, MaterialSection } from '@/data/types'
import { notify } from '@/lib/notify'
import { applyBook, type Draft } from './applyCatalog'
import { BookLookup } from './BookLookup'
import { FilePicker } from './FilePicker'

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
  const [deviceOnly, setDeviceOnly] = useState(false)
  const [progress, setProgress] = useState<number>()
  // 파일만 실패한 새 자료를 다시 저장할 때 자료가 두 개 생기지 않게 한다.
  const [savedId, setSavedId] = useState(material?.id)
  const uploading = useRef<AbortController>(undefined)
  useEffect(() => () => uploading.current?.abort(), [])
  const [title, setTitle] = useState(material?.title ?? '')
  const [url, setUrl] = useState(old?.type === 'link' ? old.url : '')
  const [totalUnits, setTotalUnits] = useState(String(material?.total ?? ''))
  const [source, setSource] = useState(material?.source ?? '')
  const lookup = useMutation({ mutationFn: lookupCatalog })
  const bookLookup = kind === 'textbook' || kind === 'workbook'
  const metadata = lookup.variables === url ? lookup.data : undefined
  const isReal = import.meta.env.VITE_DATA_SOURCE === 'supabase'
  const { data: usage } = useStorageUsage()
  const refused = Boolean(isReal && contentType === 'file' && file && !deviceOnly && serverRefusal(file.size, usage))
  const applied = useRef<Draft>(undefined)
  function fill(next: Draft) {
    applied.current = next
    setTitle(next.title)
    setSource(next.source)
    setTotalUnits(next.total)
    setRows(next.rows)
  }
  const draft = { title, source, total: totalUnits, rows }
  function applyFoundBook(book: Catalog) {
    // 쪽이 아닌 단위로 세는 자료에는 쪽수를 넣지 않는다.
    const next = applyBook(draft, unit === '쪽' ? book : { ...book, total: undefined }, applied.current)
    fill(next)
    notify(next.rows === rows && book.sections?.length ? '책 정보를 넣었어요. 적어 둔 목차는 그대로 두었어요.' : '책 정보를 넣었어요. 저장하기 전에 확인해 주세요.')
  }
  function applyMetadata() {
    if (metadata) fill(applyBook(draft, metadata, applied.current))
  }
  const edit = (id: string, patch: Partial<MaterialSection>) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)))

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const total = Number(f.get('total'))
    const content: MaterialContent | null =
      contentType === 'link' ? { type: 'link', url: String(f.get('url')).trim() } : contentType === 'file' && old?.type === 'file' ? old : null
    const controller = new AbortController()
    uploading.current = controller
    setProgress(undefined)
    save.mutate({
      id: savedId,
      file: contentType === 'file' ? file : undefined,
      keepContent: contentType === 'file' && old?.type === 'file',
      upload: { deviceOnly: deviceOnly && isReal, signal: controller.signal, onProgress: setProgress },
      input: {
        kind, unit: unit.trim(), content, total, title: String(f.get('title')).trim(), subjectId: String(f.get('subjectId')),
        source: source || kinds[kind].label,
        completed: Math.min(material?.completed ?? 0, total),
        sections: rows.filter((r) => r.title.trim()).map((r) => ({ ...r, title: r.title.trim(), range: r.range.trim() })),
      },
    }, {
      onSuccess: (m) => { notify(material ? '자료를 저장했어요' : '책장에 자료를 추가했어요'); onSaved(m); onClose() },
      onError: (error) => { if (error instanceof FileNotSaved) setSavedId(error.material.id) },
    })
  }
  const failure = save.error instanceof FileNotSaved ? `자료는 책장에 추가했지만 파일은 넣지 못했어요. ${save.error.message}`
    : save.error instanceof FileError ? `${save.error.message} 자료는 바꾸지 않았어요.`
      : save.isError ? '자료를 저장하지 못했어요. 다시 시도해 주세요.' : null
  const busy = save.isPending && contentType === 'file' && file

  return (
    <Sheet title={material ? '자료 수정' : '자료 추가'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-5">
        <Field label="종류"><Select value={kind} onChange={(k) => { setKind(k); setUnit(kinds[k].unit); setSource(''); lookup.reset() }} options={(Object.keys(kinds) as MaterialKind[]).map((k) => ({ value: k, label: kinds[k].label }))} /></Field>
        <Field label="이름"><TextInput name="title" required maxLength={isMock ? 20 : 300} value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
        <Field label="과목"><Select name="subjectId" defaultValue={material?.subjectId} options={subjects.map((s) => ({ value: s.id, label: s.name, icon: <SubjectShape shape={s.shape} color={s.color} fill={1} size={22} /> }))} /></Field>
        <fieldset>
          <legend className="font-medium">열어 볼 내용</legend>
          <FilterTabs label="내용 종류" options={contentOptions} value={contentType} onChange={setContentType} />
          {contentType === 'file' && <FilePicker current={old} file={file} deviceOnly={deviceOnly} disabled={save.isPending} onFile={setFile} onDeviceOnly={setDeviceOnly} />}
          {contentType === 'link' && (
            <div className="mt-2">
              <TextInput type="url" name="url" aria-label="링크 주소" required pattern="https?://.+" title="https://로 시작하는 주소를 넣어 주세요" placeholder="https://" value={url} disabled={lookup.isPending} onChange={(event) => { setUrl(event.target.value); setSource(''); lookup.reset() }} />
              <p className="mt-1.5 text-caption text-muted">유튜브 영상과 재생목록은 앱 안에서, 다른 사이트는 새 창에서 열려요.</p>
            </div>
          )}
        </fieldset>
        {isReal && bookLookup && <BookLookup onApply={applyFoundBook} />}
        {isReal && kind === 'youtube' && contentType === 'link' && (
          <div className="space-y-2">
            <Button type="button" variant="outline" disabled={!url.trim() || lookup.isPending}
              onClick={() => lookup.mutate(url)}>공개 자료 정보 조회</Button>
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
        {busy && <Progress label={deviceOnly ? '이 기기에 저장하는 중이에요' : '파일을 올리는 중이에요'} ratio={progress} />}
        {failure && <p role="alert" className="text-danger">{failure}</p>}
        {busy && !deviceOnly && <Button variant="outline" className="w-full" onClick={() => uploading.current?.abort()}>올리기 멈추기</Button>}
        <Button type="submit" size="lg" className="w-full" disabled={save.isPending || lookup.isPending || refused}>{material ? '저장하기' : '추가하기'}</Button>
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
