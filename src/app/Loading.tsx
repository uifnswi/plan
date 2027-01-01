export function Loading() {
  return (
    <div role="status" aria-label="불러오는 중이에요" className="py-10">
      <div aria-hidden="true" className="mx-auto max-w-[1360px] space-y-4 px-5">
        <div className="h-8 w-36 rounded bg-wash" />
        <div className="border-t border-line pt-4"><div className="h-5 w-48 rounded bg-wash" /></div>
        <div className="h-5 w-32 rounded bg-wash" />
      </div>
    </div>
  )
}
