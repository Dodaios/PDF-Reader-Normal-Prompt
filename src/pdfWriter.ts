import type { WrappedPdfiumModule } from '@embedpdf/pdfium'
import { occurrences, type Change } from './changes'

type Run = {
  index: number
  object: number
  start: number
  end: number
  text: string
  left: number
  bottom: number
  right: number
  top: number
  matrix: number[]
}
type Span = { start: number; end: number; after: string; first: number; last: number }
const unsupported = 'This page has an unsupported text layout. No changes were made.'
const overflow = 'The replacement is too long for the available space. Try a shorter version.'

function check(value: unknown, message = unsupported): asserts value {
  if (!value) throw new Error(message)
}

// Partition at word boundaries near the original line breaks. Retain the
// existing baselines, even when a selection covers more than one line.
export function distribute(value: string, weights: number[]) {
  const total = weights.reduce((sum, n) => sum + n, 0)
  const result: string[] = []
  let cursor = 0,
    used = 0
  for (const [index, weight] of weights.entries()) {
    used += weight
    if (index === weights.length - 1) {
      result.push(value.slice(cursor).trim())
      break
    }
    const desired = Math.round((value.length * used) / total)
    const previous = value.lastIndexOf(' ', desired),
      next = value.indexOf(' ', desired)
    let cut = previous > cursor && (next < 0 || desired - previous <= next - desired) ? previous : next
    if (cut <= cursor) cut = value.indexOf(' ', cursor + 1)
    if (cut < 0) cut = value.length
    result.push(value.slice(cursor, cut).trim())
    cursor = cut + 1
  }
  return result
}

function planRuns(text: string, runs: Run[], changes: Change[]) {
  const spans: Span[] = changes
    .map((change) => {
      const location = occurrences(text, change.before)[change.occurrence]
      check(location, 'Could not match this passage to editable PDF text. Select a smaller passage.')
      const { start, end } = location
      const first = runs.findIndex((r) => r.start <= start && r.end > start)
      const last = runs.findIndex((r) => r.start < end && r.end >= end)
      check(first >= 0 && last >= first)
      return { start, end, first, last, after: change.after }
    })
    .sort((a, b) => a.start - b.start)
  // Edits on the same line must all use offsets from the original stream.
  const groups: { spans: Span[]; last: number }[] = []
  for (const span of spans) {
    const group = groups.at(-1)
    if (group && group.last >= span.first) {
      check(group.spans.at(-1)!.end <= span.start, 'Two changes overlap.')
      group.spans.push(span)
      group.last = span.last
    } else groups.push({ spans: [span], last: span.last })
  }
  const replacements = new Map<Run, string>()
  for (const group of groups) {
    const targets = runs.slice(group.spans[0].first, group.last + 1)
    const base = targets[0].start
    let updated = text.slice(base, targets.at(-1)!.end)
    for (const span of group.spans.reverse()) {
      updated = updated.slice(0, span.start - base) + span.after + updated.slice(span.end - base)
    }
    const parts = distribute(
      updated.replace(/\s+/g, ' ').trim(),
      targets.map((r) => Math.max(1, r.text.length)),
    )
    targets.forEach((run, i) => replacements.set(run, parts[i]))
  }
  return replacements
}

// Runs in an isolated worker. The caller discards the entire result if the PDF.js
// round trip doesn't reproduce the expected text for every modified page.
export function rewritePdf(
  api: WrappedPdfiumModule,
  data: Uint8Array,
  changes: Change[],
  fallback?: Uint8Array,
) {
  const mem = api.pdfium
  const { malloc, free } = mem.wasmExports
  function bytes(input: Uint8Array) {
    const ptr = malloc(input.length)
    check(ptr)
    mem.HEAPU8.set(input, ptr)
    return ptr
  }
  const source = bytes(data)
  const doc = api.FPDF_LoadMemDocument(source, data.length, '')
  check(doc, 'Could not edit this PDF. Encrypted documents need an unlocked copy first.')
  const temp = malloc(64)
  let font = 0
  function bounds(o: number) {
    check(api.FPDFPageObj_GetBounds(o, temp, temp + 4, temp + 8, temp + 12))
    const [left, bottom, right, top] = mem.HEAPF32.slice(temp / 4, temp / 4 + 4)
    return { left, bottom, right, top }
  }
  function runsOf(page: number) {
    const reader = api.FPDFText_LoadPage(page)
    check(reader)
    const runs: Run[] = []
    let text = ''
    try {
      const count = api.FPDFPage_CountObjects(page)
      for (let index = 0; index < count; index++) {
        const object = api.FPDFPage_GetObject(page, index)
        if (api.FPDFPageObj_GetType(object) !== 1) continue
        const length = api.FPDFTextObj_GetText(object, reader, 0, 0)
        if (length <= 2) continue
        check(length <= 4_000_000)
        const buffer = malloc(length)
        check(buffer)
        check(api.FPDFTextObj_GetText(object, reader, buffer, length) === length)
        const value = mem.UTF16ToString(buffer).trim()
        free(buffer)
        if (!value) continue
        check(api.FPDFPageObj_GetMatrix(object, temp))
        const matrix = Array.from(mem.HEAPF32.slice(temp / 4, temp / 4 + 6))
        if (text) text += ' '
        const start = text.length
        text += value
        runs.push({ index, object, start, end: text.length, text: value, matrix, ...bounds(object) })
      }
    } finally {
      api.FPDFText_ClosePage(reader)
    }
    return { text, runs }
  }
  function matrix(object: number, values: number[]) {
    mem.HEAPF32.set(values, temp / 4)
    check(api.FPDFPageObj_SetMatrix(object, temp))
  }
  function remove(page: number, obj: number) {
    check(api.FPDFPage_RemoveObject(page, obj))
    api.FPDFPageObj_Destroy(obj)
  }
  function replaceFont(page: number, run: Run) {
    check(api.FPDFTextObj_GetFontSize(run.object, temp))
    const obj = api.FPDFPageObj_CreateTextObj(doc, font, mem.HEAPF32[temp / 4])
    check(obj)
    matrix(obj, run.matrix)
    if (api.FPDFPageObj_GetFillColor(run.object, temp, temp + 4, temp + 8, temp + 12)) {
      const [r, g, b, a] = mem.HEAPU32.slice(temp / 4, temp / 4 + 4)
      check(api.FPDFPageObj_SetFillColor(obj, r, g, b, a))
    }
    remove(page, run.object)
    check(api.FPDFPage_InsertObjectAtIndex(page, obj, run.index))
    return obj
  }

  function editPage(page: number, list: Change[]) {
    const { text, runs } = runsOf(page)
    const replacements = planRuns(text, runs, list)
    // Removing objects in reverse keeps the remaining PDFium indices stable.
    for (const [run, value] of [...replacements].reverse()) {
      if (!value) {
        remove(page, run.object)
        continue
      }
      const [a, b, c, d, x, y] = run.matrix
      check(Math.abs(b) < 0.001 && Math.abs(c) < 0.001 && a > 0 && d > 0)
      const obj = font ? replaceFont(page, run) : run.object
      const length = (value.length + 1) * 2
      const buffer = malloc(length)
      check(buffer)
      mem.stringToUTF16(value, buffer, length)
      const ok = api.FPDFText_SetText(obj, buffer)
      free(buffer)
      check(ok)
      const box = bounds(obj)
      const width = box.right - x
      check(width > 0)
      // Allow modest expansion into open space, without crossing another
      // run on the same baseline. Compress only within a legible range.
      const lastEdge = api.FPDF_GetPageWidth(page) - 12
      let limit = Math.max(
        run.right,
        Math.min(lastEdge, run.right + Math.max(12, (run.right - x) * 0.12)),
      )
      for (const other of runs)
        if (
          other !== run &&
          other.left >= run.right - 1 &&
          other.bottom < run.top &&
          other.top > run.bottom
        ) {
          limit = Math.min(limit, Math.max(run.right, other.left - 2))
        }
      const ratio = Math.min(1, (limit - x) / width)
      check(ratio >= 0.72, overflow)
      if (ratio < 1) matrix(obj, [a * ratio, b, c, d, x, y])
    }
    check(api.FPDFPage_GenerateContent(page))
  }
  try {
    check(api.FPDF_GetSecurityHandlerRevision(doc) === -1, 'Use an unencrypted PDF for text editing.')
    check(
      !api.FPDF_GetSignatureCount(doc),
      'Editing would invalidate a digital signature. Open an unsigned copy.',
    )
    if (fallback) {
      const ptr = bytes(fallback)
      font = api.FPDFText_LoadFont(doc, ptr, fallback.length, 2, true)
      free(ptr)
      check(font)
    }
    for (const n of new Set(changes.map((c) => c.page))) {
      const page = api.FPDF_LoadPage(doc, n - 1)
      check(page)
      try {
        editPage(
          page,
          changes.filter((c) => c.page === n),
        )
      } finally {
        api.FPDF_ClosePage(page)
      }
    }
    const writer = api.PDFiumExt_OpenFileWriter()
    check(writer)
    try {
      check(api.PDFiumExt_SaveAsCopy(doc, writer))
      const size = api.PDFiumExt_GetFileWriterSize(writer)
      check(size > 0)
      const output = malloc(size)
      check(output)
      try {
        api.PDFiumExt_GetFileWriterData(writer, output, size)
        return mem.HEAPU8.slice(output, output + size)
      } finally {
        free(output)
      }
    } finally {
      api.PDFiumExt_CloseFileWriter(writer)
    }
  } finally {
    if (font) api.FPDFFont_Close(font)
    api.FPDF_CloseDocument(doc)
    free(temp)
    free(source)
  }
}
