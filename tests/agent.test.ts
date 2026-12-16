import { describe, expect, it } from 'vitest'
import { plan, type Context } from '../src/agent'
import { validateParts } from '../src/model'

const ctx: Context = {
  current: 1,
  scope: 'all',
  pages: [
    'Breakfast is served every morning. The hotel provides a free shuttle to the airport.',
    'The conference starts at nine in the auditorium. Registration takes place in the lobby.',
    'A bicycle rack is available near the main entrance.',
  ].map((text) => ({ text, lines: [text], width: 1, height: 1 })),
}
describe('document tools', () => {
  it('finds evidence, and respects page scope', () => {
    expect(plan('Where is registration?', ctx).parts[0].page).toBe(2)
    expect(plan('Where is registration?', { ...ctx, scope: 'page' }).parts).toEqual([])
    expect(plan('What is the population of Brazil?', ctx).parts).toEqual([])
  })
  it('makes a multi-page summary and quiz with real quotes', () => {
    const result = plan('Summarize this document', ctx)
    expect(new Set(result.parts.map((p) => p.page)).size).toBe(3)
    const quiz = plan('Quiz me', ctx)
    expect(quiz.parts).toHaveLength(3)
    for (const part of [...result.parts, ...quiz.parts])
      expect(ctx.pages[part.page - 1].text).toContain(part.quote)
    expect(quiz.parts[0].prompt).toContain('_____')
  })
  it('compares requested pages, checks bounds and handles scans', () => {
    expect(plan('Compare pages 2 and 3', ctx).parts.map((p) => p.page)).toEqual([2, 3])
    expect(plan('Bookmark page 2', ctx).action).toEqual({ type: 'bookmark', page: 2 })
    expect(plan('Go to page 99', ctx).action).toBeUndefined()
    expect(
      plan('Summarize', { ...ctx, pages: [{ text: '', lines: [], width: 1, height: 1 }] }).title,
    ).toContain('OCR')
  })
  it('drops unfounded model citations', () => {
    const part = { page: 2, answer: 'In the lobby.', quote: 'in the lobby' }
    expect(
      validateParts(
        [part, { ...part, page: 1 }, { ...part, quote: 'made up quote' }, null],
        new Map([[2, [ctx.pages[1].text]]]),
      ),
    ).toEqual([part])
  })
  it('can locate evidence and take an action in one request', () => {
    const pages = plan('Summarize pages 1-3', ctx).parts.map((p) => p.page)
    expect(new Set(pages)).toEqual(new Set([1, 2, 3]))
    expect(plan('What does page 2 say?', ctx).parts[0].page).toBe(2)
    const r = plan('Bookmark the page about registration', ctx)
    expect(r.action).toEqual({ type: 'bookmark', page: 2 })
    expect(r.parts[0].quote).toContain('Registration')
    expect(plan('Go to the page about parrots', ctx).action).toBeUndefined()
    expect(plan('Bookmark the page about hotel parrots', ctx).action).toBeUndefined()
    expect(plan('Bookmark the page about bicycle racks', ctx).action?.page).toBe(3)
  })
  it('does not use contents lists and tracked headings as evidence for overviews', () => {
    const lines = ['Contents', '01 Maps 02', '02 Flights 03', '03 Lodging 04']
    const pages = [
      { text: lines.join(' '), lines, width: 1, height: 1 },
      ...ctx.pages.map((p) => ({ ...p, lines: ['F A C T S ' + p.text], text: 'F A C T S ' + p.text })),
    ]
    for (const q of ['Summarize document', 'Quiz me', 'What is the main idea?']) {
      const { parts } = plan(q, { ...ctx, pages })
      expect(parts.length).toBeGreaterThan(0)
      for (const part of parts) {
        expect(part.page).toBeGreaterThan(1)
        expect(part.quote).not.toContain('F A C T S')
      }
    }
  })
})
