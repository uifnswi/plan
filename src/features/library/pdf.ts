import { getDocument, GlobalWorkerOptions, InvalidPDFException, PasswordException, version } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl
const assets = `${import.meta.env.BASE_URL}pdfjs/${version}/`

/** 다 쓰면 destroy로 닫는다. */
export async function openPdf(file: Blob) {
  return getDocument({ data: await file.arrayBuffer(), cMapUrl: `${assets}cmaps/`, cMapPacked: true, standardFontDataUrl: `${assets}standard_fonts/`, wasmUrl: `${assets}wasm/`, iccUrl: `${assets}iccs/` })
}

export const pdfFailure = (error: unknown) =>
  error instanceof PasswordException ? 'password' : error instanceof InvalidPDFException ? 'broken' : 'tool'

export async function countPages(file: Blob) {
  const task = await openPdf(file)
  try { return (await task.promise).numPages }
  finally { void task.destroy() }
}
