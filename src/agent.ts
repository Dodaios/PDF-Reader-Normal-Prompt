import type { PageInfo } from './types'

export type Passage = { page: number; quote: string }
export type Part = Passage & { answer?: string; prompt?: string }
export type Answer = {
  title: string
  parts: Part[]
  steps: string[]
  action?: { page: number; type: 'jump' | 'bookmark' }
}
export type Context = {
  pages: PageInfo[]
  current: number
  scope: 'all' | 'page'
  selection?: Passage & { occurrence?: number }
}
export type Turn = { question: string; result: Answer }
export type Progress = (step: string) => void

const ignore = new Set(
  (
    'the of to it with a be on as is or by in their our for from was this which that ' +
    'and but an at if there are do when into all his her them then i me my we they its not while what ' +
    'can you how page pages describe did why does have has had who will would please give about tell most were ' +
    'document pdf author text say says where explain show main key find some could should more list'
  ).split(' '),
)

function terms(input: string) {
  return (input.toLowerCase().match(/[\p{L}\d]+/gu) ?? [])
    .filter((term) => !ignore.has(term))
    .map((term) => {
      if (term.length > 4 && term.endsWith('ies')) return term.slice(0, -3) + 'y'
      if (term.length >= 4 && /[^sui]s$/.test(term)) return term.slice(0, -1)
      return term.length > 5 ? term.replace(/(ing|ed)$/u, '') : term
    })
}
export function normalize(text: string) {
  return text.replace(/\s+/gu, ' ').trim()
}

export function passages(
  { pages, current, scope, selection }: Context,
  requested?: Set<number>,
): Passage[] {
  if (selection) return [selection]
  const repeats = new Map<string, number>()
  for (const page of pages)
    for (const line of new Set(page.lines)) {
      if (line.length < 80) repeats.set(line, (repeats.get(line) ?? 0) + 1)
    }
  const output: Passage[] = []
  pages.forEach(({ text, lines }, index) => {
    if (scope === 'page' && index + 1 !== current) return
    if (requested?.size && !requested.has(index + 1)) return
    const relevant = lines.filter(
      (line) => !(/^\d+$/.test(line) || (repeats.get(line) ?? 0) > Math.max(1, pages.length * 0.55)),
    )
    const start = relevant.findIndex((line) => line.length > 38 && !/^(?:\p{Lu} ){4}/u.test(line))
    const source =
      start > 0 && relevant.slice(0, start).every((l) => l.length <= 38 && !/[.!?]$/.test(l))
        ? relevant.slice(start)
        : relevant
    const prose = normalize(source.join(' ')) || text
    // Keep quotes contiguous so a citation can be located in the original text layer.
    const contiguous = prose && text.includes(prose) ? prose : text
    const segments = contiguous.split(/(?<=[.!?。！？])\s+/u)
    for (const segment of segments) {
      let rest = segment.replace(/^(?:\p{Lu} ){4,}/u, '').trim()
      while (rest.length > 520) {
        const end = Math.max(300, rest.lastIndexOf(' ', 520))
        output.push({ page: index + 1, quote: rest.slice(0, end) })
        rest = rest.slice(end).trim()
      }
      if (rest) output.push({ page: index + 1, quote: rest })
    }
  })
  const sentences = output.filter((p) => /[.!?。！？]["’”]?$/.test(p.quote))
  return sentences.length >= 3 && scope === 'all' && !requested?.size
    ? output.filter((p) => {
        const lines = pages[p.page - 1].lines
        const indexPage =
          lines.filter((line) => /\s\d+$/.test(line)).length >= Math.max(3, lines.length * 0.5)
        return !indexPage && !(p.page === 1 && lines.length <= 6 && !/[.!?。！？]$/.test(p.quote))
      })
    : output
}

export function rank(items: Passage[], query: string) {
  const duration = /\bhow long\b/i.test(query)
  const tokens = new Set(terms(query.replace(/how long/i, '')))
  const corpus = items.map((p) => new Set(terms(p.quote)))
  const counts = new Map<string, number>()
  for (const words of corpus) for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1)
  const score = items.map((p, i) => {
    const words = corpus[i]
    let value = 0
    if (tokens.size) {
      for (const token of tokens)
        if (words.has(token)) value += Math.log(1 + items.length / (counts.get(token) ?? 1))
      if (query.trim() && p.quote.toLowerCase().includes(query.trim().toLowerCase())) value += 5
      if (
        value > 0 &&
        /\b(how many|when|how long)\b/i.test(query) &&
        /\d|\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(p.quote)
      )
        value += 1
      if (duration && /\b(seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b/i.test(p.quote))
        value += 3
    } else {
      for (const word of words) value += Math.log(1 + (counts.get(word) ?? 0))
      if (p.quote.length < 32) value *= 0.45
    }
    const lengthPenalty = 1 + Math.pow(words.size / 20, 1.35)
    return { p, value: value / lengthPenalty }
  })
  return score
    .filter((s) => s.value > 0)
    .sort((a, b) => b.value - a.value)
    .map((s) => s.p)
}

function representative(items: Passage[], practical = false) {
  const first = new Set<number>()
  const scores = new Map<Passage, number>()
  const ranked = rank(items, '')
  const priority = new Map(ranked.map((p, i) => [p, 1 - i / ranked.length]))
  for (const p of items) {
    let score = priority.get(p) ?? 0
    if (!first.has(p.page)) score += 0.65
    first.add(p.page)
    if (
      /^.{1,38}\b(?:is|are|means|gives|needs|have|records|requires|refers|enables|allows|can|helps|provides)\b/i.test(
        p.quote,
      )
    )
      score += 1.1
    if (/^(?:I|My|This|Then|He|She|They|It|We|There|That|The first)\b/i.test(p.quote)) score -= 0.95
    if (
      /^(?:draw|listen|keep|mark|begin|start|read|try|use|stay|make|write|visit|add|take)\b/i.test(
        p.quote,
      )
    )
      score += practical ? 2 : -0.6
    if (p.quote.length < 29 || p.quote.length > 300 || !/[.!?。！？]["’”]?$/.test(p.quote)) score -= 1.6
    scores.set(p, score)
  }
  return [...items].sort((a, b) => scores.get(b)! - scores.get(a)!)
}

function diverse(items: Passage[], limit: number) {
  const first: Passage[] = [],
    rest: Passage[] = []
  const seen = new Set<number>()
  for (const p of items) {
    if (seen.has(p.page)) rest.push(p)
    else {
      seen.add(p.page)
      first.push(p)
    }
    if (first.length >= limit) break
  }
  return first.concat(rest).slice(0, limit)
}

function quiz(items: Passage[]) {
  const questions: Part[] = []
  const used = new Set<string>()
  for (const p of diverse(items, 20)) {
    const candidates = p.quote.match(/[\p{L}]{5,}/gu) ?? []
    const word = candidates
      .filter((t) => !ignore.has(t.toLowerCase()) && !used.has(t.toLowerCase()))
      .sort((a, b) => b.length - a.length)[0]
    if (!word) continue
    used.add(word.toLowerCase())
    questions.push({ ...p, prompt: p.quote.replace(new RegExp(word, 'giu'), '_____'), answer: word })
    if (questions.length === 3) break
  }
  return questions
}

export function requestedPages(query: string, count: number) {
  const pageRefs = Array.from(
    query.matchAll(/\b(?:pages?|p\.?)\s*(\d+)(?:\s*(and|vs\.?|,|to|[-–])\s*(?:pages?\s*)?(\d+))?/gi),
  )
  const numbers = new Set<number>()
  for (const [, start, join, end] of pageRefs) {
    const a = Number(start),
      b = Number(end)
    numbers.add(a)
    if (!end) continue
    if (/^(?:to|[-–])$/i.test(join) && a < b && b <= count)
      for (let n = a + 1; n < b; n++) numbers.add(n)
    numbers.add(b)
  }
  return numbers
}

const noMatch =
  'I couldn’t find a matching passage. Try a phrase from the PDF or broaden the page range.'
export function plan(question: string, ctx: Context, previous?: Turn): Answer {
  const query = question.trim()
  const steps: string[] = []
  const result = (title: string, parts: Part[] = [], action?: Answer['action']) => ({
    title,
    parts,
    steps,
    action,
  })
  const selection = ctx.selection
  const count = ctx.pages.length
  const numbers = requestedPages(query, count)
  const requested = [...numbers][0] ?? ctx.current
  if ([...numbers].some((n) => n < 1 || n > count))
    return result('This PDF has ' + count + ' pages. Choose a page between 1 and ' + count + '.')
  if (
    /^(?:please )?(?:go to|jump to|open|take me to|bookmark|save)(?: the)?(?: current)? (?:page|p\.?)\s*\d*[.!]?$/i.test(
      query,
    )
  ) {
    const bookmark = /bookmark|save/i.test(query)
    steps.push('Checked page number')
    return result((bookmark ? 'Bookmarked page ' : 'Opened page ') + requested + '.', [], {
      page: requested,
      type: bookmark ? 'bookmark' : 'jump',
    })
  }
  if (/\bhow many pages\b/i.test(query)) return result('This PDF has ' + count + ' pages.')
  const scope = selection
    ? 'the selected text'
    : numbers.size > 2
      ? numbers.size + ' selected pages'
      : numbers.size
        ? 'page ' + [...numbers].join(' and page ')
        : ctx.scope === 'page'
          ? 'page ' + ctx.current
          : count + ' pages'
  if (ctx.scope === 'page' && [...numbers].some((n) => n !== ctx.current) && !selection)
    return result('Select Whole document to read other pages.')
  const items = passages(ctx, numbers)
  steps.push('Read ' + scope)
  if (!items.length)
    return result('I found no readable text here. Image-only scans need OCR before I can search them.')
  if (/\b(quiz|test me|flashcards?)\b/i.test(query)) {
    steps.push('Selected recall questions')
    const questions = quiz(representative(items))
    return result(
      questions.length ? 'Fill in the missing words' : 'There isn’t enough text here for a quiz.',
      questions,
    )
  }
  const keyIdeas = /key (?:points?|takeaways?|ideas?|insights?|themes?)|takeaways/i.test(query)
  const summary =
    keyIdeas ||
    /\b(summari[zs]\w*|summary|overview|recap|tl;?dr)\b|main (?:points?|ideas?|themes?)|what(?:’s|'s| is) (?:this|the)(?: (?:document|pdf|book|paper))? about|explain (?:this|the) page/i.test(
      query,
    )
  if (numbers.size > 1 && /compare|contrast|difference|vs\b/i.test(query)) {
    steps.push('Compared the requested pages')
    return result(
      'Passages side by side',
      [...numbers].flatMap((n) =>
        rank(
          items.filter((p) => p.page === n),
          '',
        ).slice(0, 1),
      ),
    )
  }
  if (
    summary ||
    (!selection && numbers.size && !terms(query.replace(/\b(?:pages?|p\.?)\s*\d+/gi, '')).length)
  ) {
    steps.push('Ranked passages by topic and page')
    const choices = representative(items, keyIdeas)
    const selected = diverse(
      choices,
      keyIdeas || numbers.size === 1 || ctx.scope === 'page' ? 3 : 5,
    ).sort((a, b) => items.indexOf(a) - items.indexOf(b))
    return result(keyIdeas ? 'Key takeaways' : 'Summary in the document’s words', selected)
  }
  if (selection && /context|explain|meaning|selection|selected/i.test(query)) {
    const full = ctx.pages[selection.page - 1].text
    const start = full.indexOf(normalize(selection.quote))
    const quote =
      start < 0
        ? selection.quote
        : full
            .slice(
              Math.max(0, full.lastIndexOf('. ', Math.max(0, start - 120)) + 1),
              start + selection.quote.length + 170,
            )
            .trim()
    steps.push('Read surrounding sentences')
    return result('Selection in context', [{ page: selection.page, quote }])
  }
  const target = query.match(
    /^(?:please )?(bookmark|go to|jump to|open|take me to) (?:the )?(?:page |section )?(?:about |on |mentioning |with )?(.+?)\??$/i,
  )
  if (target && !selection) {
    const phrase = target[2]
    const required = terms(phrase)
    if (!required.length) return result(noMatch)
    const best = rank(items, phrase).find((p) => {
      const evidence = new Set(terms(p.quote))
      return required.every((t) => evidence.has(t))
    })
    if (!best) return result(noMatch)
    const bookmark = target[1].toLowerCase() === 'bookmark'
    steps.push('Located “' + phrase + '” on page ' + best.page)
    return result((bookmark ? 'Bookmarked page ' : 'Opened page ') + best.page + '.', [best], {
      page: best.page,
      type: bookmark ? 'bookmark' : 'jump',
    })
  }
  const followup =
    previous && /^(?:and |what about |tell me more|more|go on|why|what else|continue)/i.test(query)
  const subject = followup ? previous.question + ' ' + query : query
  const search = subject
    .replace(/(?:pages?|p\.)\s*\d+/gi, '')
    .replace(/^(?:search for|find|look up)\s+/i, '')
    .replace(/["?]/g, '')
    .trim()
  steps.push('Searched for relevant sentences')
  const ranked = rank(items, search).filter(
    (p) => !followup || !previous.result.parts.some((part) => part.quote === p.quote),
  )
  if (!ranked.length || !terms(search).length) return result(noMatch)
  steps.push('Checked page references')
  return result('Most relevant passages', ranked.slice(0, 3))
}
