import { useEffect, useRef, useState } from 'react'
import { changedText, compact, type Change } from './changes'
import { openBook, readPage, download } from './pdf'
import type { Book, PageInfo } from './types'

function write(file: Blob, changes: Change[], fallback: boolean, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    const worker = new Worker(new URL('./edit.worker.ts', import.meta.url), { type: 'module' })
    const finish = () => {
      signal.removeEventListener('abort', cancel)
      worker.terminate()
    }
    const cancel = () => {
      finish()
      reject(new Error('PDF edit cancelled or timed out.'))
    }
    signal.addEventListener('abort', cancel, { once: true })
    worker.onmessage = ({ data }) => {
      finish()
      if (data.error) reject(new Error(data.error))
      else resolve(data.edited)
    }
    worker.onerror = () => {
      finish()
      reject(new Error('The PDF editor could not process this document.'))
    }
    const fallbackUrl = fallback
      ? new URL('./pdfjs/standard_fonts/LiberationSans-Regular.ttf', document.baseURI).href
      : undefined
    worker.postMessage({ file, changes, fallbackUrl })
  })
}

async function materialize(file: File, signal: AbortSignal) {
  return openBook(file, signal, (request) => request?.cancel())
}

async function applyToCopy(book: Book, pages: PageInfo[], changes: Change[], signal: AbortSignal) {
  const expected = new Map<number, string>()
  for (const n of new Set(changes.map((c) => c.page))) {
    const next = changedText(
      pages[n - 1].text,
      changes.filter((c) => c.page === n),
    )
    expected.set(n, compact(next))
  }
  // Missing subset glyphs can silently appear as blanks. Reparse the bytes
  // independently with PDF.js. Retry with an embedded font before failing.
  for (const fallback of [false, true]) {
    const bytes = await write(book.original, changes, fallback, signal)
    const file = new File([bytes], book.name, { type: 'application/pdf' })
    const copy = await materialize(file, signal)
    let accepted = false
    try {
      let matches = copy.pdf.numPages === book.pdf.numPages
      for (const [n, target] of expected) {
        const actual = await readPage(await copy.pdf.getPage(n))
        if (compact(actual.text) !== target) matches = false
      }
      signal.throwIfAborted()
      if (matches) {
        accepted = true
        return copy
      }
    } finally {
      if (!accepted) await copy.pdf.loadingTask.destroy()
    }
  }
  throw new Error(
    'The saved text did not match the preview. Try another wording or select a smaller passage.',
  )
}

type Entry = { file: File; page: number }
export function useRevisions(original: Book, dirty: (value: boolean) => void) {
  const [book, setBook] = useState(original)
  const [entries, store] = useState<Entry[]>([])
  const [cursor, move] = useState(-1)
  const [busy, working] = useState(false)
  const operation = useRef<AbortController | null>(null)
  const [saved, save] = useState<Blob>()
  const modified = cursor >= 0
  const unsaved = modified && saved !== book.original
  const filename = original.name.replace(/\.pdf$/i, '') + ' - edited.pdf'
  useEffect(() => {
    dirty(unsaved)
    if (!unsaved) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved, dirty])
  useEffect(
    () => () => {
      operation.current?.abort()
    },
    [],
  )
  useEffect(
    () => () => {
      if (book !== original) void book.pdf.loadingTask.destroy().catch(() => {})
    },
    [book, original],
  )

  async function perform(task: (signal: AbortSignal) => Promise<Book>) {
    if (operation.current) throw new Error('Finish the current edit first.')
    const control = new AbortController()
    operation.current = control
    working(true)
    try {
      const next = await task(AbortSignal.any([control.signal, AbortSignal.timeout(60000)]))
      if (control.signal.aborted) {
        if (next !== original) void next.pdf.loadingTask.destroy()
        throw new Error('The document has changed.')
      }
      setBook(next)
      return next
    } finally {
      operation.current = null
      working(false)
    }
  }
  async function apply(changes: Change[], pages: PageInfo[]) {
    if (!changes.length || pages.length !== book.pdf.numPages)
      throw new Error('Wait for the PDF to finish loading.')
    const next = await perform((signal) => applyToCopy(book, pages, changes, signal))
    const history = entries.slice(0, cursor + 1)
    history.push({ file: next.original as File, page: changes[0].page })
    // Never skip an intermediate revision when stepping back.
    store(history)
    move(history.length - 1)
  }
  async function step(direction: 1 | -1) {
    const index = cursor + direction
    const target = entries[index]
    const page = entries[Math.max(cursor, index)].page
    await perform(async (signal) => (target ? materialize(target.file, signal) : original))
    move(index)
    return page
  }
  function downloadCopy() {
    download(book.original, modified ? filename : original.name)
    save(book.original)
  }
  return {
    book,
    modified,
    busy,
    unsaved,
    apply,
    step,
    downloadCopy,
    canUndo: modified,
    canRedo: cursor + 1 < entries.length,
  }
}
