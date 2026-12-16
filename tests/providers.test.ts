import { afterEach, describe, expect, it, vi } from 'vitest'
import { allowed, parseQuestion } from '../server/bridge'
import { catalogModels, checkAccount, cliEnvironment } from '../server/codex'
import { askModel, localModels, prepareQuestion } from '../src/model'
import { plan, type Context } from '../src/agent'
import type { Model } from '../src/providers'

const ctx: Context = {
  current: 1,
  scope: 'all',
  pages: [
    'The first paragraph contains a sentence about drivers.',
    'Trains depart from the lower platform.',
  ].map((text) => ({ text, lines: [text], width: 1, height: 1 })),
}
const model: Model = { provider: 'ollama', label: 'Example', id: 'example' }
const query = 'Where do trains depart?'
const answer = plan(query, ctx)

describe('Codex bridge', () => {
  it('only accepts local, same-origin Folio requests', () => {
    const headers = {
      host: '127.0.0.1:5187',
      origin: 'http://127.0.0.1:5187',
      'sec-fetch-site': 'same-origin',
      'x-folio-client': 'reader',
      'content-type': 'application/json',
    }
    const socket = { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1' }
    const request = { method: 'POST', headers, socket }
    expect(allowed(request)).toBe(true)
    for (const override of [
      { origin: 'https://example.test' },
      { 'sec-fetch-site': 'cross-site' },
      { origin: '' },
      { 'x-folio-client': '' },
      { 'x-forwarded-for': '192.0.2.1' },
      { host: 'example.test:5187', origin: 'http://example.test:5187' },
    ]) {
      expect(allowed({ ...request, headers: { ...headers, ...override } })).toBe(false)
    }
    expect(allowed({ ...request, method: 'GET' })).toBe(false)
    expect(allowed({ ...request, socket: { ...socket, remoteAddress: '192.0.2.1' } })).toBe(false)
  })
  it('rejects API key accounts and strips key and routing environment variables', () => {
    expect(() => checkAccount('chatgpt')).not.toThrow()
    for (const mode of [null, 'apiKey', 'amazonBedrock', undefined])
      expect(() => checkAccount(mode)).toThrow('codex login')
    expect(
      cliEnvironment({
        HOME: 'home',
        OPENAI_API_KEY: 'example',
        CODEX_API_KEY: 'example',
        OPENAI_BASE_URL: 'https://example.test',
        NODE_OPTIONS: 'test',
      }),
    ).toEqual({ HOME: 'home' })
  })
  it('filters hidden, invalid and non-text Codex models', () => {
    expect(
      catalogModels([
        { model: 'visible' },
        { model: '--arg' },
        { model: 'not-text', inputModalities: ['image'] },
        { model: 'hidden', hidden: true },
        { model: 'default', isDefault: true },
      ]).map((m) => m.id),
    ).toEqual(['default', 'visible'])
  })
  it('limits input and accepts no client-controlled execution settings', () => {
    const payload = {
      model: 'example',
      question: query,
      evidence: [{ page: 2, text: ctx.pages[1].text }],
    }
    expect(parseQuestion({ ...payload, cwd: 'bad', tools: ['shell'] })).toEqual(payload)
    for (const override of [
      { model: '-m' },
      { evidence: [] },
      { question: 'x'.repeat(3001) },
      { evidence: [{ page: 1, text: 'x'.repeat(16001) }] },
    ])
      expect(() => parseQuestion({ ...payload, ...override })).toThrow()
  })
})

describe('model context', () => {
  it('can answer from the cover and from the end of a long revised page', () => {
    const title = 'A guide to listening'
    const lines = [title, 'Landscape study']
    const text = 'Familiar sounds in the street. '.repeat(500) + 'The signal changed to violet.'
    const pages = [
      { ...ctx.pages[0], lines, text: lines.join(' ') },
      { ...ctx.pages[1], lines: [text], text },
    ]
    const doc = { ...ctx, pages, current: 2 }
    const question = 'What is the title?'
    expect(
      prepareQuestion(model, question, doc, undefined, plan(question, doc)).input.evidence[0].text,
    ).toContain(title)
    const topic = 'What changed to violet on page 2?'
    const result = prepareQuestion(model, topic, doc, undefined, plan(topic, doc)).input
    expect(result.evidence.some((e) => e.text.includes('violet'))).toBe(true)
    expect(result.evidence.every((e) => e.page === 2)).toBe(true)
  })
  it('limits selections and explicit page requests, including follow-up tools', () => {
    const previous = { question: 'A private question', result: answer }
    const selected = { page: 2, quote: 'lower platform' }
    const { input, search, allowed } = prepareQuestion(
      model,
      query,
      { ...ctx, selection: selected },
      previous,
      answer,
    )
    expect(input.history).toBeUndefined()
    expect(input.evidence).toEqual([{ page: 2, text: selected.quote }])
    expect(allowed(1)).toBe(false)
    expect(allowed(2)).toBe(false)
    expect(search('drivers')).toEqual([])
    const scoped = prepareQuestion(model, 'Summarize page 2', ctx, previous, answer)
    expect(scoped.allowed(1)).toBe(false)
    expect(scoped.search('drivers')).toEqual([])
    expect(scoped.input.evidence[0].page).toBe(2)
    expect(scoped.input.history).toBeUndefined()
  })
  it('orders installed models by size and hides cloud entries', () => {
    expect(
      localModels([
        { name: 'larger', size: 50 },
        { name: 'cloud:test' },
        { name: 'remote', remote_host: 'outside' },
        { name: 'small', size: 1 },
        null,
      ]).map((m) => m.id),
    ).toEqual(['small', 'larger'])
  })
  afterEach(() => vi.unstubAllGlobals())
  const ask = () =>
    askModel(model, query, ctx, undefined, answer, () => {}, new AbortController().signal)
  it('does not send excerpts to a remote alias', async () => {
    const fake = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ models: [{ name: model.id }] }))
      .mockResolvedValueOnce(Response.json({ remote_host: 'outside' }))
    vi.stubGlobal('fetch', fake)
    await expect(ask()).rejects.toThrow('local Ollama')
    expect(fake).toHaveBeenCalledTimes(2)
  })
  it('rejects incomplete output even with a valid-looking JSON message', async () => {
    const fake = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ models: [{ name: model.id }] }))
      .mockResolvedValueOnce(Response.json({ capabilities: ['completion'] }))
      .mockResolvedValueOnce(
        Response.json({ done: false, message: { content: '{"tool":"answer","parts":[]}' } }),
      )
    vi.stubGlobal('fetch', fake)
    await expect(ask()).rejects.toThrow('did not complete')
  })
})
