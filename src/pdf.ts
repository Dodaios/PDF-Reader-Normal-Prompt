import {
  GlobalWorkerOptions,
  getDocument,
  PasswordResponses,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { Book, PageInfo, Section } from './types'

GlobalWorkerOptions.workerSrc = workerUrl
const assets = new URL('./pdfjs/', document.baseURI).href
export type PasswordRequest = { retry: boolean; respond: (value: string) => void; cancel: () => void }

export async function openBook(
  file: File | null,
  signal: AbortSignal,
  prompt: (request: PasswordRequest | null) => void,
): Promise<Book> {
  const blob =
    file ??
    (await fetch('./the-shape-of-silence.pdf', { signal }).then<Blob>((response) => {
      if (!response.ok) throw new Error('Sample unavailable')
      return response.blob()
    }))
  const data = await blob.arrayBuffer()
  if (!new TextDecoder().decode(data.slice(0, 1024)).includes('%PDF-')) throw new Error('Invalid PDF')
  const hash = await crypto.subtle.digest('SHA-256', data)
  const key =
    'folio.v1.' + Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
  signal.throwIfAborted()
  const task = getDocument({
    data,
    cMapUrl: assets + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: assets + 'standard_fonts/',
    wasmUrl: assets + 'wasm/',
    iccUrl: assets + 'iccs/',
  })
  let cancelled = false
  const stop = () => {
    void task.destroy().catch(() => {})
  }
  signal.addEventListener('abort', stop, { once: true })
  task.onPassword = (respond: (value: string) => void, reason: number) => {
    if (signal.aborted) return
    prompt({
      retry: reason === PasswordResponses.INCORRECT_PASSWORD,
      respond: (value) => {
        prompt(null)
        respond(value)
      },
      cancel: () => {
        cancelled = true
        prompt(null)
        stop()
      },
    })
  }
  try {
    const pdf = await task.promise
    const { width, height } = (await pdf.getPage(1)).getViewport({ scale: 1 })
    return {
      pdf,
      name: file?.name ?? 'The Shape of Silence.pdf',
      key,
      original: blob,
      firstSize: { width, height },
      sample: !file,
    }
  } catch (error) {
    if (cancelled) throw new DOMException('Cancelled', 'AbortError')
    if (!signal.aborted) stop()
    throw error
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

export async function resolvePage(pdf: PDFDocumentProxy, dest: unknown) {
  const target = typeof dest === 'string' ? await pdf.getDestination(dest) : dest
  if (!Array.isArray(target) || !target.length) return null
  const n = 1 + (typeof target[0] === 'number' ? target[0] : await pdf.getPageIndex(target[0]))
  return n >= 1 && n <= pdf.numPages ? n : null
}

export async function outline(pdf: PDFDocumentProxy) {
  const sections: Section[] = []
  type Entries = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>
  async function visit(entries: Entries, depth: number) {
    for (const entry of entries ?? []) {
      const page = await resolvePage(pdf, entry.dest).catch(() => null)
      if (page) sections.push({ title: entry.title, page, depth })
      if (entry.items?.length) await visit(entry.items, depth + 1)
    }
  }
  await visit(await pdf.getOutline(), 0)
  return sections
}

export async function readPage(page: PDFPageProxy): Promise<PageInfo> {
  const { width, height } = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  const lines: string[] = []
  let line = ''
  for (const item of content.items) {
    if (!('str' in item)) continue
    line += item.str
    if (item.hasEOL) {
      if (line.trim()) lines.push(line.trim())
      line = ''
    }
  }
  if (line.trim()) lines.push(line.trim())
  return { width, height, lines, text: lines.join(' ').replace(/\s+/gu, ' ').trim() }
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.download = name
  link.href = url
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
