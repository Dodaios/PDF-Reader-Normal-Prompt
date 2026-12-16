import {
  normalize,
  passages,
  rank,
  requestedPages,
  type Context,
  type Answer,
  type Progress,
  type Turn,
  type Part,
} from './agent'
import {
  answerInstructions,
  editInstructions,
  ProviderError,
  type Model,
  type DocumentQuestion,
  type Excerpt,
} from './providers'
import { editContext, exactRequest, literalEdit, validateChanges, type Proposal } from './changes'
import editSchema from '../server/edit.schema.json'

const endpoint = 'http://127.0.0.1:11434/api/'

async function ollama(path: string, signal: AbortSignal, body?: object) {
  let response: Response
  try {
    response = await fetch(endpoint + path, {
      signal,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      ...(body
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        : {}),
    })
  } catch {
    signal.throwIfAborted()
    throw new ProviderError('Could not reach Ollama. Start Ollama and check its allowed origins.')
  }
  if (!response.ok) {
    if (response.status === 403)
      throw new ProviderError('Ollama blocked this origin. Open Folio on 127.0.0.1.')
    const error = await response.json().catch(() => ({}))
    if (/memory|VRAM/i.test(error?.error))
      throw new ProviderError('This model needs more memory. Choose a smaller local model.')
    throw new ProviderError(
      'Ollama could not run the request (HTTP ' +
        response.status +
        '). Check your model and available memory.',
    )
  }
  return response.json()
}

async function codex(path: 'models' | 'answer' | 'edit', signal: AbortSignal, body?: DocumentQuestion) {
  const unavailable = 'Start Folio with npm run dev or npm run preview on this computer to use Codex.'
  if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname))
    throw new ProviderError(unavailable)
  const response = await fetch('/__folio/codex/' + path, {
    method: 'POST',
    signal,
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', 'X-Folio-Client': 'reader' },
    body: JSON.stringify(body ?? {}),
  })
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new ProviderError(unavailable)
  const data = await response.json()
  if (!response.ok) throw new ProviderError(data.error || unavailable)
  return data
}

export function localModels(entries: unknown): Model[] {
  if (!Array.isArray(entries)) return []
  return entries
    .filter(
      (m) =>
        m &&
        typeof m.name === 'string' &&
        m.name &&
        !m.remote_model &&
        !m.remote_host &&
        !/cloud/i.test(m.name),
    )
    .sort((a, b) => (a.size ?? 0) - (b.size ?? 0))
    .map((m) => ({ provider: 'ollama', id: m.name, label: m.name }))
}

export async function listModels(provider: 'ollama' | 'codex', signal: AbortSignal): Promise<Model[]> {
  if (provider === 'codex') return (await codex('models', signal)).models
  return localModels((await ollama('tags', signal)).models)
}

// Only quotes that can be traced to supplied evidence become clickable citations.
export function validateParts(values: unknown, evidence: Map<number, string[]>): Part[] {
  if (!Array.isArray(values)) return []
  const parts: Part[] = []
  for (const item of values.slice(0, 8)) {
    if (!item || typeof item.quote !== 'string' || typeof item.answer !== 'string') continue
    let quote = normalize(item.quote)
    const page = item.page
    // A short answer such as a date may come with a one-word quote. Use
    // its actual context so that a single digit is never the whole citation.
    if (quote && quote.length < 5) {
      const source = evidence.get(page)?.find((s) => s.includes(quote))
      if (source) {
        const index = source.indexOf(quote)
        quote = source.slice(Math.max(0, index - 50), index + quote.length + 50).trim()
      }
    }
    if (
      quote.length < 5 ||
      !item.answer.trim() ||
      !evidence.get(page)?.some((chunk) => chunk.includes(quote))
    )
      continue
    if (!parts.some((p) => p.page === page && p.quote === quote))
      parts.push({ page, quote, answer: item.answer.trim().slice(0, 1600) })
  }
  return parts
}

const toolInstructions = [
  answerInstructions,
  'Return one JSON object. Set tool to "answer" for the final answer. Example: {"tool":"answer","parts":[{"answer":"claim","page":2,"quote":"exact supporting phrase"}]}.',
  'Only if evidence is missing, use {"tool":"search","query":"words"} or {"tool":"read","page":2}. Never request a tool with zero remaining calls.',
].join(' ')

// Evidence is collected before any network call. For a selection, no surrounding
// text or earlier conversation is sent, even when the previous scope was broader.
export function prepareQuestion(
  model: Model,
  question: string,
  ctx: Context,
  previous: Turn | undefined,
  local: Answer,
) {
  const requested = requestedPages(question, ctx.pages.length)
  const items = passages(ctx, requested)
  const allowed = (page: number) =>
    Number.isInteger(page) &&
    !!ctx.pages[page - 1] &&
    !ctx.selection &&
    (ctx.scope === 'all' || page === ctx.current) &&
    (!requested.size || requested.has(page))
  const search = (q: string): Excerpt[] =>
    rank(items, q)
      .slice(0, 10)
      .map((p) => ({ page: p.page, text: p.quote }))
  const history =
    previous && !ctx.selection && !requested.size && ctx.scope === 'all'
      ? previous.question.slice(0, 500) +
        '\n' +
        previous.result.parts
          .map((p) => p.answer ?? p.quote)
          .join(' ')
          .slice(0, 1000)
      : undefined
  let evidence: Excerpt[]
  if (ctx.selection) {
    evidence = [{ page: ctx.selection.page, text: normalize(ctx.selection.quote).slice(0, 10000) }]
  } else if (ctx.scope === 'page' || requested.size === 1) {
    const page = ctx.scope === 'page' ? ctx.current : [...requested][0]
    evidence = allowed(page) ? [{ page, text: ctx.pages[page - 1].text.slice(0, 10000) }] : []
    if (evidence.length && ctx.pages[page - 1].text.length > 10000) {
      evidence.push(
        ...search(question)
          .filter((e) => !evidence[0].text.includes(e.text))
          .slice(0, 8),
      )
    }
  } else {
    const primary = local.parts
      .filter((p) => allowed(p.page))
      .map((p) => ({ page: p.page, text: p.quote }))
    const related = search(question)
    // The extraction ranker omits decorative headers and short covers.
    // Direct questions can depend on them, including after a title edit.
    const headings: Excerpt[] = []
    if (
      /\b(title|subtitle|cover|author|name of (?:this|the) (?:book|pdf|document))\b/i.test(question) &&
      allowed(1)
    ) {
      headings.push({ page: 1, text: ctx.pages[0].text.slice(0, 1200) })
    }
    if (
      allowed(ctx.current) &&
      (/\b(heading|chapter|current|changed|new|edited|updated)\b/i.test(question) || !related.length)
    ) {
      headings.push({ page: ctx.current, text: ctx.pages[ctx.current - 1].text.slice(0, 1900) })
    }
    evidence = [
      ...headings.filter((e) => e.text.trim()),
      ...primary,
      ...(related.length ? related : search('')),
    ]
      .filter((e, i, all) => all.findIndex((a) => a.page === e.page && a.text === e.text) === i)
      .slice(0, 12)
  }
  const input: DocumentQuestion = { model: model.id, question, evidence, history }
  return { input, search, allowed }
}

async function localTurn(
  model: string,
  messages: { role: string; content: string }[],
  signal: AbortSignal,
  thinking: boolean,
  format: object | 'json' = 'json',
) {
  const data = await ollama('chat', signal, {
    model,
    messages,
    format,
    stream: false,
    ...(thinking ? { think: false } : {}),
    options: { temperature: 0.1, num_predict: 1200 },
  })
  if (data.done !== true || data.done_reason === 'length' || typeof data.message?.content !== 'string')
    throw new ProviderError('Ollama did not complete its answer.')
  try {
    return JSON.parse(data.message.content)
  } catch {
    throw new ProviderError('This model did not return a structured answer. Try another local model.')
  }
}

export async function askModel(
  model: Model,
  query: string,
  ctx: Context,
  previous: Turn | undefined,
  local: Answer,
  progress: Progress,
  signal: AbortSignal,
): Promise<Answer> {
  const steps: string[] = []
  const status = (s: string) => {
    progress(s)
    steps.push(s)
  }
  status('Gathering passages')
  const { input, search, allowed } = prepareQuestion(model, query, ctx, previous, local)
  const evidence = new Map<number, string[]>()
  function record(snippets: Excerpt[]) {
    for (const { page, text } of snippets)
      evidence.set(page, [...(evidence.get(page) ?? []), normalize(text)])
  }
  function finish(values: unknown) {
    status('Checking quoted sources')
    const parts = validateParts(values, evidence).slice(
      0,
      /summar|overview|takeaway|compare|list/i.test(query) ? 5 : 3,
    )
    if (!parts.length) throw new ProviderError('The model returned no matching quotes.')
    return { title: 'Answer from ' + model.label, parts, steps }
  }
  if (!input.evidence.some((e) => e.text.trim())) return local
  record(input.evidence)
  if (model.provider === 'codex') {
    status('Asking ChatGPT via Codex')
    return finish((await codex('answer', signal, input)).parts)
  }
  status('Checking local model')
  const thinking = await checkLocal(model, signal)
  const messages = [
    { role: 'system', content: toolInstructions },
    {
      role: 'user',
      content: JSON.stringify({ question: query, history: input.history, currentPage: ctx.current }),
    },
  ]
  let snippets = input.evidence
  for (let turn = 0; turn < 4; turn++) {
    if (turn === 0) status('Asking ' + model.label + ' locally')
    messages.push({
      role: 'user',
      content: JSON.stringify({ evidence: snippets, remainingToolCalls: 3 - turn }),
    })
    const result = await localTurn(model.id, messages, signal, thinking)
    if (result?.tool === 'answer' || Array.isArray(result?.parts)) return finish(result.parts)
    if (turn === 3) break
    messages.push({ role: 'assistant', content: JSON.stringify(result) })
    if (result?.tool === 'read' && allowed(result.page)) {
      status('Reading page ' + result.page)
      snippets = [{ page: result.page, text: ctx.pages[result.page - 1].text.slice(0, 6000) }]
    } else if (result?.tool === 'search' && typeof result.query === 'string') {
      status('Searching for “' + result.query.slice(0, 50) + '”')
      snippets = search(result.query.slice(0, 180))
    } else break
    record(snippets)
  }
  throw new ProviderError('Ollama could not complete its document search.')
}

async function checkLocal(model: Model, signal: AbortSignal) {
  const models = await listModels('ollama', signal)
  if (!models.some((m) => m.id === model.id))
    throw new ProviderError('The selected model is no longer installed locally.')
  const details = await ollama('show', signal, { model: model.id })
  if (details.remote_model || details.remote_host)
    throw new ProviderError('Choose a local Ollama model.')
  if (Array.isArray(details.capabilities) && !details.capabilities.includes('completion'))
    throw new ProviderError('This Ollama model cannot generate text.')

  return details.capabilities?.includes('thinking') === true
}

export async function proposeChanges(
  model: Model,
  query: string,
  ctx: Context,
  status: Progress,
  signal: AbortSignal,
): Promise<Proposal> {
  if (model.provider === 'builtin') return literalEdit(query, ctx)
  const exact = exactRequest(query) ? literalEdit(query, ctx).changes[0] : undefined
  const input = exact
    ? { model: model.id, question: query, evidence: [{ page: exact.page, text: exact.before }] }
    : editContext(model, query, ctx)
  if (ctx.selection) input.question = ('Edit only the selected passage. ' + query).slice(0, 3000)
  let response
  if (model.provider === 'codex') {
    status('Drafting changes with Codex')
    response = await codex('edit', signal, input)
  } else {
    status('Checking local model')
    const thinking = await checkLocal(model, signal)
    status('Drafting changes with ' + model.label)
    response = await localTurn(
      model.id,
      [
        { role: 'system', content: editInstructions },
        {
          role: 'user',
          content: JSON.stringify({ question: input.question, evidence: input.evidence }),
        },
      ],
      signal,
      thinking,
      editSchema,
    )
  }
  signal.throwIfAborted()
  if (exact) {
    const edits = response?.edits
    const verified =
      Array.isArray(edits) &&
      edits.length === 1 &&
      edits[0]?.page === exact.page &&
      edits[0].before === exact.before &&
      edits[0].after === exact.after
    return { changes: [exact], author: verified ? model.label : 'Exact replacement from your request' }
  }
  return { changes: validateChanges(response?.edits, ctx, input.evidence), author: model.label }
}
