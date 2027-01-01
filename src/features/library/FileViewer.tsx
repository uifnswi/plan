import { lazy, Suspense, useEffect, useState } from 'react'
import { Button } from '@/components/Button'
import { TextInput } from '@/components/Field'
import { Progress } from '@/components/Progress'
import { isMock } from '@/data'
import { acceptedFiles, checkFile, fileSize } from '@/data/fileRules'
import { useAccount, useUpdateMaterial } from '@/data/hooks'
import { keepsFiles, saveLocalFile, setKeepsFiles } from '@/data/localFiles'
import { PAGE_UNIT, savedPages } from '@/data/pages'
import { PAGE_WAIT, PDF_ITEM, type Places } from '@/data/places'
import type { Material } from '@/data/types'
import { notify } from '@/lib/notify'
import { Loading } from '@/app/Loading'
import { useMaterialFile } from './useMaterialFile'
import { useRecordPages } from './usePdfPages'

const PdfView = lazy(() => import('./PdfView').then((m) => ({ default: m.PdfView })))

export function FileViewer({ material: m, pdf, places }: { material: Material; pdf: boolean; places: Places }) {
  const { file, error, ratio, retry } = useMaterialFile(m)
  const update = useUpdateMaterial()
  const record = useRecordPages()
  const pages = m.unit === PAGE_UNIT
  if (error?.code === 'device') return <OtherDevice material={m} onAdded={retry} />
  if (error) {
    return (
      <div role="alert" className="border-t border-ink pt-8">
        <p className="text-heading font-semibold">파일을 내려받지 못했어요</p>
        <p className="mt-2 mb-6 text-muted">{error.message}</p>
        <Button onClick={retry}>다시 받기</Button>
      </div>
    )
  }
  if (!file) return <div className="max-w-sm py-10"><Progress label="파일을 받는 중이에요" ratio={ratio} /></div>
  return (
    <>
      <KeepOffer material={m} file={file} />
      {pdf ? <Suspense fallback={<Loading />}>
        <PdfView
          file={file} title={m.title} onPages={(count) => { if (savedPages(m.content) !== count) void record(m, count) }} savedPage={m.completed}
          startPage={places.get(PDF_ITEM) ?? (pages ? m.completed + 1 : 1)} onPage={(page) => places.note(PDF_ITEM, page, PAGE_WAIT)}
          onSavePage={pages ? (page) => {
            if (page > m.total) notify(`전체 분량이 ${m.total}쪽으로 적혀 있어요. 위에서 먼저 고쳐 주세요.`)
            else update.mutate({ id: m.id, patch: { completed: page } }, { onSuccess: () => notify('진도를 저장했어요') })
          } : undefined}
        />
      </Suspense> : <ImageView file={file} title={m.title} />}
    </>
  )
}

/** 처음 여는 파일을 이 기기에 둘지 한 번만 묻는다. */
function KeepOffer({ material: { id, content }, file }: { material: Material; file: Blob }) {
  const account = useAccount()
  const [asked, setAsked] = useState(() => !account?.id || keepsFiles(account.id) !== null)
  if (isMock || asked || !account?.id || content?.type !== 'file' || content.local) return null
  const accountId = account.id
  async function choose(keep: boolean) {
    setAsked(true)
    try {
      await setKeepsFiles(accountId, keep)
      if (keep && content?.type === 'file') await saveLocalFile(accountId, id, content.path ?? 'legacy', 'cache', file)
      if (keep) notify('이 기기에 저장했어요. 설정에서 언제든 끌 수 있어요.')
    } catch { notify('이 브라우저에 파일을 저장하지 못했어요.') }
  }
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-y border-line py-3">
      <p className="min-w-60 flex-1">연 파일을 이 기기에 저장할까요? 다음부터 내려받지 않고 열어요. <span className="text-muted">로그아웃하면 지워요.</span></p>
      <div className="flex gap-2">
        <Button variant="quiet" onClick={() => void choose(false)}>저장 안 함</Button>
        <Button variant="outline" onClick={() => void choose(true)}>저장</Button>
      </div>
    </div>
  )
}

/** 다른 기기에만 둔 파일. 같은 파일을 넣으면 여기에서도 열 수 있다. */
function OtherDevice({ material: { id, content }, onAdded }: { material: Material; onAdded: () => void }) {
  const account = useAccount()
  const [error, setError] = useState<string>()
  if (content?.type !== 'file' || !content.local || !account?.id) return null
  const { local, name, size } = content
  const accountId = account.id
  async function add(picked: File) {
    const file = await checkFile(picked)
    if (typeof file === 'string') return setError(file)
    if (size && file.size !== size) return setError(`${name}과 크기가 달라요. 다른 파일로 바꾸려면 자료 수정에서 넣어 주세요.`)
    try {
      await saveLocalFile(accountId, id, local!, 'only', file)
      onAdded()
    } catch { setError('이 브라우저에 파일을 저장하지 못했어요. 기기의 남은 공간을 확인해 주세요.') }
  }
  return (
    <div className="max-w-xl border-t border-ink pt-8">
      <p className="text-heading font-semibold">이 기기에는 파일이 없어요</p>
      <p className="mt-2 mb-6 text-muted">파일을 넣은 기기에만 저장한 자료예요. 같은 파일을 넣으면 여기서도 열 수 있고, 진도는 그대로 이어져요.</p>
      <p className="mb-2 font-medium break-all">{name}{size ? `, ${fileSize(size)}` : ''}</p>
      <TextInput type="file" aria-label="같은 파일 넣기" accept={acceptedFiles} className="py-1.5 !pl-1.5 file:mr-3 file:h-9 file:cursor-pointer file:rounded-lg file:border-0 file:bg-ink file:px-4 file:font-medium file:text-paper"
        onChange={(event) => { const picked = event.target.files?.[0]; setError(undefined); if (picked) void add(picked) }} />
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
    </div>
  )
}

function ImageView({ file, title }: { file: Blob; title: string }) {
  const [url, setUrl] = useState<string>()
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  if (broken) return <p role="alert" className="py-10 text-item">이미지를 열지 못했어요. 파일이 손상되지 않았는지 확인해 주세요.</p>
  return url ? <img src={url} alt={title} className="max-w-full" onError={() => setBroken(true)} /> : null
}
