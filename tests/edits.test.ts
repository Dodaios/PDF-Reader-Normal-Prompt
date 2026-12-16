import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium'
import { PDFDocument } from 'pdf-lib'
import { rewritePdf } from '../src/pdfWriter'
import { changedText, editContext, literalEdit, validateChanges, type Change } from '../src/changes'
import { builtin } from '../src/providers'
import type { Context } from '../src/agent'

const context: Context = {
  current: 1,
  scope: 'all',
  pages: ['A red house beside a red barn.', 'The sky is blue.'].map((text) => ({
    width: 200,
    height: 200,
    text,
    lines: [text],
  })),
}
const source = { page: 1, text: context.pages[0].text }
const change = { page: 1, before: 'red', after: 'green' }
describe('bounded edits', () => {
  it('distinguishes repeated words and rejects ambiguous or overlapping proposals', () => {
    expect(() => validateChanges([change], context, [source])).toThrow('occurrence')
    const edits = validateChanges(
      [change],
      { ...context, selection: { page: 1, quote: 'red', occurrence: 1 } },
      [{ page: 1, text: 'red' }],
    )
    expect(changedText(source.text, edits)).toBe('A red house beside a green barn.')
    expect(() =>
      validateChanges(
        [
          { ...change, before: 'red barn' },
          { ...change, before: 'barn' },
        ],
        context,
        [source],
      ),
    ).toThrow('overlap')
  })
  it('refuses invented text, other pages and output outside a selection', () => {
    expect(() => validateChanges([{ ...change, before: 'orange' }], context, [source])).toThrow()
    expect(() =>
      validateChanges([{ page: 2, before: 'blue', after: 'gray' }], context, [source]),
    ).toThrow()
    expect(() => editContext(builtin, 'Rewrite page 2', { ...context, scope: 'page' })).toThrow()
    const ctx = { ...context, selection: { page: 1, quote: 'house' } }
    expect(editContext(builtin, 'Rewrite this', ctx).evidence).toEqual([{ page: 1, text: 'house' }])
    expect(() => validateChanges([{ ...change, before: 'barn' }], ctx, [source])).toThrow()
  })
  it('supports exact replacements without an external model', () => {
    expect(literalEdit('Replace "sky" with "lake"', context).changes).toEqual([
      { page: 2, before: 'sky', after: 'lake', occurrence: 0 },
    ])
  })
})
describe('native PDF changes', () => {
  let api: WrappedPdfiumModule
  beforeAll(async () => {
    api = await init({
      wasmBinary: new Uint8Array(readFileSync('node_modules/@embedpdf/pdfium/dist/pdfium.wasm')).buffer,
    })
    api.PDFiumExt_Init()
  })
  function read(data: Uint8Array, n: number) {
    const mem = api.pdfium
    const ptr = mem.wasmExports.malloc(data.length)
    mem.HEAPU8.set(data, ptr)
    const doc = api.FPDF_LoadMemDocument(ptr, data.length, '')
    const page = api.FPDF_LoadPage(doc, n - 1)
    const layer = api.FPDFText_LoadPage(page)
    const count = api.FPDFText_CountChars(layer)
    const out = mem.wasmExports.malloc(2 * count + 2)
    api.FPDFText_GetText(layer, 0, count, out)
    const result = mem.UTF16ToString(out)
    api.FPDFText_ClosePage(layer)
    api.FPDF_ClosePage(page)
    api.FPDF_CloseDocument(doc)
    mem.wasmExports.free(out)
    mem.wasmExports.free(ptr)
    return result.replace(/\s+/gu, ' ').trim()
  }
  it('changes multiple words in one object and preserves the original and other pages', async () => {
    const doc = await PDFDocument.create()
    doc.addPage().drawText(source.text, { size: 16 })
    doc.addPage().drawText('A second page.')
    const original = await doc.save()
    const changes: Change[] = [
      { ...change, occurrence: 1 },
      { ...change, before: 'house', after: 'shed', occurrence: 0 },
    ]
    const edited = rewritePdf(api, original, changes)
    expect(read(edited, 1)).toBe('A red shed beside a green barn.')
    expect(read(edited, 2)).toBe('A second page.')
    expect(read(original, 1)).toBe(source.text)
    expect(() =>
      rewritePdf(api, original, [
        { ...changes[0], after: 'A paragraph that is too long to fit.'.repeat(15) },
      ]),
    ).toThrow('too long')
  })
  it('keeps multiline replacements searchable in the saved document', () => {
    const original = readFileSync('public/the-shape-of-silence.pdf')
    const before = 'A sound map records the position of a listener and the sounds around them.'
    const after = 'A sound map shows listeners where each sound is coming from.'
    const edited = rewritePdf(api, original, [{ page: 4, before, after, occurrence: 0 }])
    expect(read(edited, 4)).toContain(after)
    expect(read(edited, 4)).not.toContain(before)
    expect(read(edited, 4)).toContain('Draw a small circle')
  })
  it('can substitute a local font for missing characters', async () => {
    const doc = await PDFDocument.create()
    doc.addPage().drawText('Hello there.', { size: 16 })
    const after = 'Grüße, Welt!'
    const edited = rewritePdf(
      api,
      await doc.save(),
      [{ page: 1, before: 'Hello there.', after, occurrence: 0 }],
      readFileSync('node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'),
    )
    expect(read(edited, 1)).toBe(after)
  })
})
