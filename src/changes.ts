import type { Context } from './agent'
import { normalize, requestedPages, rank, passages } from './agent'
import type { DocumentQuestion, Excerpt, Model } from './providers'

export type Change = { page: number; before: string; after: string; occurrence: number }
export type Proposal = { changes: Change[]; author: string }

export function wantsEdit(input: string) {
  return /^(?:(?:please|can you|could you|would you)\s+)*(?:replace|change|rewrite|revise|reword|shorten|rephrase|update|correct|delete|remove|fix|rename|edit|simplify|translate|make (?:the|this|my|it)|insert|add (?:the )?(?:word|sentence|phrase))\b/i.test(
    input.trim(),
  )
}

export function compact(text: string) {
  return text.replace(/\s+/gu, '')
}

// PDF.js can join fragments that PDFium splits into separate text objects.
// Ignore spacing while locating a quote, but return offsets into the original.
export function occurrences(text: string, quote: string) {
  const needle = compact(quote)
  if (!needle) return []
  const offsets: number[] = []
  for (let i = 0; i < text.length; i++) if (!/\s/u.test(text[i])) offsets.push(i)
  const flat = compact(text)
  const hits: { start: number; end: number }[] = []
  for (let i = flat.indexOf(needle); i !== -1; i = flat.indexOf(needle, i + needle.length)) {
    hits.push({ start: offsets[i], end: offsets[i + needle.length - 1] + 1 })
  }
  return hits
}

export function changedText(text: string, changes: Change[]) {
  const ranges = changes
    .map((change) => {
      const location = occurrences(text, change.before)[change.occurrence]
      if (!location)
        throw new Error('The original passage could not be located. Select the text again.')
      return { ...location, after: change.after }
    })
    .sort((a, b) => b.start - a.start)
  let right = text.length
  for (const { start, end, after } of ranges) {
    if (end > right) throw new Error('Two changes overlap. Apply them separately.')
    text = text.slice(0, start) + after + text.slice(end)
    right = start
  }
  return text
}

const noText = 'No editable text was found here. Scanned pages need OCR first.'
export function editContext(model: Model, question: string, ctx: Context): DocumentQuestion {
  const requested = requestedPages(question, ctx.pages.length)
  if ([...requested].some((p) => !ctx.pages[p - 1]))
    throw new Error('This PDF does not contain the requested page.')
  if (ctx.selection) {
    const { page, quote } = ctx.selection
    if (requested.size && (!requested.has(page) || requested.size > 1))
      throw new Error('The selected passage is on a different page.')
    if (quote.length > 4000) throw new Error('Select a shorter passage, up to 4,000 characters.')
    return { model: model.id, question, evidence: [{ page, text: normalize(quote) }] }
  }
  if (ctx.scope === 'page' && [...requested].some((p) => p !== ctx.current))
    throw new Error('Choose Whole document to edit another page.')
  const only = ctx.scope === 'page' ? new Set([ctx.current]) : requested
  const allowed = (page: number) => !only.size || only.has(page)
  const evidence: Excerpt[] = []
  let remaining = 15000
  function include(page: number, text: string) {
    if (!text.trim() || !allowed(page) || text.length > remaining || evidence.length >= 16) return
    if (evidence.some((e) => e.page === page && e.text.includes(text))) return
    evidence.push({ page, text })
    remaining -= text.length
  }
  const matches = rank(passages(ctx, only), question)
  // Prefer entire explicitly requested pages. Otherwise include the visible
  // page plus the best matches from the rest of the document.
  for (const n of only.size ? only : [ctx.current]) {
    const text = ctx.pages[n - 1].text
    if (text.length <= 10000) include(n, text)
    else include(n, text.slice(0, 3500))
  }
  for (const match of matches) include(match.page, match.quote)
  if (!only.size && ctx.current !== 1) include(1, ctx.pages[0].text.slice(0, 1000))
  if (!evidence.length) throw new Error(noText)
  return { model: model.id, question, evidence }
}

export function validateChanges(raw: unknown, ctx: Context, evidence: Excerpt[]): Change[] {
  if (!Array.isArray(raw) || !raw.length)
    throw new Error('No matching change was proposed. Select a passage and describe the new wording.')
  if (raw.length > 10) throw new Error('Request up to ten changes at a time.')
  const changes = raw.map((item) => {
    if (
      !item ||
      !Number.isInteger(item.page) ||
      typeof item.before !== 'string' ||
      typeof item.after !== 'string'
    )
      throw new Error('The model did not return a valid edit. Try a more specific instruction.')
    const page = item.page as number
    const before = normalize(item.before),
      after = normalize(item.after)
    if (
      !before ||
      before.length > 4000 ||
      after.length > 4000 ||
      !ctx.pages[page - 1] ||
      !evidence.some((e) => e.page === page && normalize(e.text).includes(before))
    )
      throw new Error(
        'The proposed source text does not match the PDF. Select the exact passage and try again.',
      )
    const text = ctx.pages[page - 1].text
    const hits = occurrences(text, before)
    let occurrence = 0
    if (ctx.selection) {
      const selection = ctx.selection
      const range = occurrences(text, selection.quote)[selection.occurrence ?? 0]
      if (page !== selection.page || !range) throw new Error('The selection could not be located.')
      const matches = hits.filter((hit) => hit.start >= range.start && hit.end <= range.end)
      if (matches.length !== 1) throw new Error('Select one occurrence of the text to change.')
      occurrence = hits.indexOf(matches[0])
    } else if (hits.length !== 1)
      throw new Error('Select the exact occurrence to change on page ' + page + '.')
    const hit = hits[occurrence]
    const original = normalize(text.slice(hit.start, hit.end))
    if (original === after)
      throw new Error('The suggested text is unchanged. Try a different instruction.')
    return { page, before: original, after, occurrence }
  })
  for (const page of new Set(changes.map((c) => c.page)))
    changedText(
      ctx.pages[page - 1].text,
      changes.filter((c) => c.page === page),
    )
  return changes
}

export function exactRequest(question: string) {
  return (
    question.match(
      /(?:replace|change|rename|update)\s+["“]([^"”]+)["”]\s+(?:with|to)\s+["“]([^"”]*)["”]/i,
    ) ??
    question.match(
      /(?:replace|change|rename|update)\s+['‘]([^'’]+)['’]\s+(?:with|to)\s+['‘]([^'’]*)['’]/i,
    )
  )
}
export function literalEdit(question: string, ctx: Context): Proposal {
  const pair = exactRequest(question)
  const target = pair?.[1] ?? ctx.selection?.quote
  let after =
    pair?.[2] ??
    question.match(
      /^(?:replace|change|rename)(?: (?:this|the selection|selected text))? (?:with|to) ["“]?(.+?)["”]?$/i,
    )?.[1]
  if (/^delete (this|selection|the selection|selected text)$/i.test(question.trim())) after = ''
  if (!target || after === undefined)
    throw new Error(
      'Choose an Ollama or ChatGPT model below for rewrites. The built-in agent can replace exact text, e.g. Replace "old" with "new".',
    )
  const pages = requestedPages(question, ctx.pages.length)
  const matches = ctx.pages.flatMap(({ text }, i) => {
    const page = i + 1
    if (
      (ctx.scope === 'page' && page !== ctx.current) ||
      (ctx.selection && page !== ctx.selection.page) ||
      (pages.size && !pages.has(page))
    )
      return []
    return occurrences(text, target).length ? [{ page, text }] : []
  })
  if (matches.length !== 1)
    throw new Error(
      matches.length
        ? 'Specify a page or select one occurrence to replace.'
        : 'No matching text found in this scope.',
    )
  const changes = validateChanges([{ page: matches[0].page, before: target, after }], ctx, matches)
  return { changes, author: 'Built-in agent' }
}
