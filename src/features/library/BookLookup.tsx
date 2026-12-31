import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/Button'
import { Field, TextInput } from '@/components/Field'
import { koreanNotice, lookupCatalog, looksLikeIsbn, searchBooks, type BookSearch, type Catalog } from '@/data/catalog'

/** ISBN이나 제목으로 교재를 찾고, 확인된 정보만 편집 화면에 넣는다. */
export function BookLookup({ onApply }: { onApply: (book: Catalog) => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<BookSearch>()
  const detail = useMutation({ mutationFn: lookupCatalog })
  const search = useMutation({ mutationFn: searchBooks, onSuccess: setResults })
  const pending = detail.isPending || search.isPending
  const error = detail.error ?? search.error
  function find() {
    const input = query.trim()
    if (!input || pending) return
    setResults(undefined)
    detail.reset()
    search.reset()
    if (looksLikeIsbn(input)) detail.mutate(input)
    else search.mutate(input)
  }
  const book = detail.data
  return (
    <div className="space-y-3">
      <Field label="교재 정보 찾기" hint="ISBN이나 책 제목을 넣어 주세요.">
        <div className="flex gap-2">
          <TextInput aria-label="ISBN이나 책 제목" value={query} maxLength={100} enterKeyHint="search"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); find() } }} />
          <Button variant="outline" className="!h-12" disabled={!query.trim() || pending} onClick={find}>{pending ? '찾는 중' : '찾기'}</Button>
        </div>
      </Field>
      {error && <p role="alert" className="text-danger">{error.message}</p>}
      {results && !book && (
        <div>
          {koreanNotice[results.korean] && <p className="mb-2 text-caption text-muted">{koreanNotice[results.korean]}</p>}
          <ul aria-label="찾은 교재" className="max-h-96 overflow-y-auto border-t border-ink">
            {results.results.map((item) => (
              <li key={item.isbn}>
                <button type="button" disabled={pending} onClick={() => detail.mutate(item.isbn)} className="flex w-full gap-3 border-b border-line py-3 text-left hover:border-ink disabled:opacity-45">
                  <Cover url={item.cover} />
                  <span className="min-w-0">
                    <span className="block font-medium">{item.title}</span>
                    <span className="block text-caption text-muted">{[item.author, item.publisher].filter(Boolean).join(', ')}</span>
                    <span className="block text-caption text-muted">{item.isbn}, {item.provider}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {book && <BookDetail book={book} onApply={() => onApply(book)} onBack={results ? () => detail.reset() : undefined} />}
    </div>
  )
}

function BookDetail({ book, onApply, onBack }: { book: Catalog; onApply: () => void; onBack?: () => void }) {
  const sections = book.sections ?? []
  const missing = [!book.total && '전체 쪽수', !sections.length && '목차'].filter(Boolean).join('와 ')
  return (
    <div className="border-y border-ink py-4">
      <div className="flex gap-4">
        <Cover url={book.cover} large />
        <div className="min-w-0">
          <p className="text-item font-semibold">{book.title}</p>
          {book.author && <p>{book.author}</p>}
          {book.publisher && <p className="text-muted">{book.publisher}</p>}
          {book.total && <p className="text-muted">{book.total}쪽</p>}
          <p className="mt-1 text-caption text-muted">출처 {book.providers?.join(', ') ?? book.source}</p>
        </div>
      </div>
      {sections.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer font-medium">목차 {sections.length}개 보기</summary>
          <ol className="mt-2 max-h-60 overflow-y-auto text-caption">{sections.map((row, i) => <li key={i} className="flex justify-between gap-3 border-b border-line py-1.5"><span>{row.title}</span><span className="text-muted">{row.range}</span></li>)}</ol>
        </details>
      )}
      {missing && <p className="mt-3 text-caption text-muted">제공된 {missing} 정보가 없어요. 아래에 직접 입력해 주세요.</p>}
      {book.korean && koreanNotice[book.korean] && <p className="mt-1 text-caption text-muted">{koreanNotice[book.korean]}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={onApply}>이 책으로 채우기</Button>
        {onBack && <Button variant="quiet" onClick={onBack}>목록으로</Button>}
      </div>
    </div>
  )
}

/** 표지가 없거나 불러오지 못하면 자리만 비운다. */
function Cover({ url, large }: { url?: string; large?: boolean }) {
  const [failed, setFailed] = useState(false)
  const size = large ? 'h-32 w-23' : 'h-18 w-13'
  return url && !failed
    ? <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`${size} shrink-0 rounded-[3px] border border-ink bg-white object-cover`} />
    : <span aria-hidden="true" className={`${size} shrink-0 rounded-[3px] border border-line bg-wash`} />
}
