import { test, expect, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { readFile } from 'node:fs/promises'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const current = (page: Page) => page.getByLabel('Page number')
const ask = async (page: Page, text: string) => {
  await page.getByLabel('Ask a question').fill(text)
  await button(page, 'Send question').click()
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw err
  })
  await page.goto('/')
  // Cold WebKit startup on shared runners includes worker and font initialization.
  await expect(page.locator('.paper[data-page="1"] canvas[data-painted]')).toBeVisible({
    timeout: 30000,
  })
  await expect(button(page, 'Summarize document')).toBeEnabled()
})

test('links, sidebar, zoom, rotation and search', async ({ page }) => {
  await button(page, 'Next page').click()
  await expect(current(page)).toHaveValue('2')
  await button(page, 'Jump to page 4').click()
  await expect(current(page)).toHaveValue('4')
  await button(page, 'Bookmark page').click()
  await button(page, 'Bookmarks').click()
  await button(page, 'Page 4').click()
  await button(page, 'Outline').click()
  await page.locator('.nav-line').filter({ hasText: 'A room of quiet' }).click()
  await expect(current(page)).toHaveValue('5')
  await button(page, 'Zoom in').click()
  await expect(button(page, 'Zoom options')).toContainText('110%')
  await button(page, 'Rotate clockwise').click()
  {
    const rect = await page.locator('.paper[data-page="5"]').boundingBox()
    expect(rect!.width).toBeGreaterThan(rect!.height)
  }
  await button(page, 'Fit page').click()
  await button(page, 'Search document').click()
  await page.getByLabel('Find in PDF').fill('piano')
  await expect(current(page)).toHaveValue('7')
  await expect(page.locator('.hit.found').first()).toBeInViewport()
  await page.getByLabel('Find in PDF').fill('river')
  await expect(page.locator('.hit.found').first()).toBeInViewport()
  await button(page, 'Next result').click()
  await expect(page.locator('.find-box [role=status]')).toContainText('2 /')
  await button(page, 'Close search').click()
  await button(page, 'Focus mode').click()
  await expect(page.locator('.assistant')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(page.locator('.assistant')).toBeVisible()
})

test('local answers, jump to a quote, quiz, and bookmark commands', async ({ page }) => {
  const remote: string[] = []
  page.on('request', (req) => {
    if (!req.url().startsWith('http://127.0.0.1:43157/') && !req.url().startsWith('blob:'))
      remote.push(req.url())
  })
  await ask(page, 'What is a sound map?')
  const result = page.locator('.passage').first()
  await expect(result).toContainText('A sound map records')
  await result.locator('button').click()
  await expect(current(page)).toHaveValue('4')
  await expect(page.locator('.hit.found').first()).toBeInViewport()
  await ask(page, 'Summarize this page')
  const summary = page.locator('.reply').last().locator('.citation')
  await expect(summary).toHaveText(['Page 4', 'Page 4', 'Page 4'])
  await ask(page, 'Bookmark page 6')
  await expect(page.locator('.reply').last()).toContainText('Bookmarked page 6')
  await ask(page, 'Go to page 6')
  await expect(current(page)).toHaveValue('6')
  await expect(button(page, 'Remove bookmark')).toBeVisible()
  await button(page, 'New chat').click()
  await button(page, 'Quiz me').click()
  await expect(page.locator('.passage')).toHaveCount(3)
  await page.locator('.passage summary').first().click()
  await expect(page.locator('.passage details').first()).toHaveAttribute('open', '')
  await button(page, 'New chat').click()
  await button(page, 'Summarize document').click()
  await expect(page.locator('.citation')).toHaveCount(5)
  await expect(page.locator('.reply')).toContainText('Silence is a way of paying attention.')
  await expect(page.locator('.reply')).not.toContainText('Contents')
  await expect(page.locator('.reply')).not.toContainText('P R A C T I C E')
  expect(remote).toEqual([])
})

test('imports a PDF, handles invalid files and keeps annotations after reopen', async ({ page }) => {
  const pdf = await PDFDocument.create()
  pdf
    .addPage([600, 720])
    .drawText('A violet balloon is floating above Paris.', { x: 32, y: 570, size: 22 })
  const bytes = Buffer.from(await pdf.save())
  const upload = (buffer: Buffer) =>
    page
      .locator('input[type=file]')
      .setInputFiles({ name: 'Travel notes.pdf', mimeType: 'application/pdf', buffer })
  await upload(bytes)
  await expect(button(page, 'Document menu')).toHaveText('Travel notes.pdf')
  await expect(page.locator('.paper .textLayer')).toContainText('violet balloon')
  await ask(page, 'Where is the balloon?')
  await expect(page.locator('.passage')).toContainText('Paris')
  await button(page, 'Add note').click()
  await page.locator('.paper').click({ position: { x: 195, y: 280 } })
  await page.getByLabel('Note', { exact: true }).fill('Remember Paris')
  await button(page, 'Save').click()
  await expect(page.locator('.pin')).toBeVisible()
  await button(page, 'Highlight text').click()
  const line = page.locator('.textLayer span').filter({ hasText: 'violet' }).first()
  const pos = (await line.boundingBox())!
  await page.mouse.move(pos.x + 1, pos.y + pos.height / 2)
  await page.mouse.down()
  await page.mouse.move(pos.x + pos.width - 2, pos.y + pos.height / 2, { steps: 10 })
  await page.mouse.up()
  await expect(page.locator('.mark').first()).toBeVisible()
  await button(page, 'Notes').click()
  await expect(page.locator('.note-list')).toContainText('Remember Paris')
  await expect(page.locator('.note-list')).toContainText('violet')
  const downloaded = page.waitForEvent('download')
  await button(page, 'Export annotated PDF').click()
  const download = await downloaded
  expect(download.suggestedFilename()).toContain('annotated')
  const annotated = await PDFDocument.load(await readFile(await download.path()))
  expect(annotated.getPage(0).node.Annots()?.size()).toBe(1)
  await page.reload()
  await expect(button(page, 'Document menu')).toContainText('Silence')
  await upload(bytes)
  await expect(page.locator('.pin')).toBeVisible()
  await expect(page.locator('.mark').first()).toBeVisible()
  await upload(Buffer.from('not a PDF'))
  await expect(page.getByRole('alert')).toContainText('Could not open')
  await expect(page.locator('.pin')).toBeVisible()
  await button(page, 'Download PDF').click({ trial: true })
})

test('small screens keep the page accessible and assistant usable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.assistant')).toBeHidden()
  await button(page, 'Toggle navigation').click()
  await button(page, 'Page 3').click()
  await expect(current(page)).toHaveValue('3')
  await button(page, 'Show assistant').click()
  await button(page, 'Question scope').click()
  await button(page, 'Current page').click()
  await button(page, 'Find key takeaways').click()
  await expect(page.locator('.citation').first()).toHaveText('Page 3')
  await page.locator('.citation').first().click()
  await expect(page.locator('.assistant')).toBeHidden()
  await expect(page.locator('.hit.found').first()).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})

test('Ollama opt-in filters remote models and validates tool calls', async ({ page }) => {
  let calls = 0
  await page.route('http://127.0.0.1:11434/api/**', async (route) => {
    const tags = route.request().url().endsWith('tags')
    if (route.request().url().endsWith('show'))
      return route.fulfill({ json: { capabilities: ['completion'] } })
    const tool = () =>
      ++calls === 1
        ? { tool: 'read', page: 4 }
        : {
            tool: 'answer',
            parts: [
              { quote: 'A sound map records', answer: 'It maps what the listener hears.', page: 4 },
              { quote: 'no such text', answer: 'Fake evidence', page: 5 },
            ],
          }
    await route.fulfill({
      json: tags
        ? {
            models: [
              { name: 'remote:cloud' },
              { name: 'local-example' },
              { name: 'other', remote_model: 'remote' },
            ],
          }
        : { done: true, message: { content: JSON.stringify(tool()) } },
    })
  })
  await page.locator('.model').click()
  await button(page, 'Ollama').click()
  await expect(button(page, 'local-example')).toBeVisible()
  await expect(page.locator('.model-option')).toHaveCount(1)
  await button(page, 'local-example').click()
  await ask(page, 'What is a sound map?')
  await expect(page.locator('.passage')).toHaveCount(1)
  await expect(page.locator('.passage')).toContainText('It maps')
  expect(calls).toBe(2)
  await page.reload()
  await expect(page.locator('.model')).toContainText('local-example')
  await page.locator('.model').click()
  await page
    .getByRole('button', { name: /Built-in agent/ })
    .first()
    .click()
  await page.reload()
  await expect(page.locator('.model')).toContainText('Built-in agent')
})

test('ChatGPT is opt-in, checks citations, and does not inherit local chat', async ({ page }) => {
  const requests: string[] = []
  await page.route('**/__folio/codex/**', async (route) => {
    const request = route.request()
    expect(request.headers()['x-folio-client']).toBe('reader')
    requests.push(request.url())
    if (request.url().endsWith('/models')) {
      return route.fulfill({
        json: { models: [{ provider: 'codex', id: 'example', label: 'Example model' }] },
      })
    }
    const payload = request.postDataJSON()
    expect(payload.model).toBe('example')
    expect(payload.history).toBeUndefined()
    expect(payload.evidence).toHaveLength(1)
    expect(payload.evidence[0].page).toBe(4)
    expect(payload.evidence[0].text).toContain('A sound map records')
    await route.fulfill({
      json: {
        parts: [
          { answer: 'A map of the sounds around you.', quote: 'A sound map records', page: 4 },
          { answer: 'Invented material', quote: 'A sound map records', page: 7 },
        ],
      },
    })
  })
  await ask(page, 'What is the listening practice?')
  await expect(page.locator('.reply')).toBeVisible()
  expect(requests).toHaveLength(0)
  await page.locator('.model').click()
  await button(page, 'ChatGPT via Codex').click()
  await button(page, 'Example model').click()
  await ask(page, 'What is a sound map on page 4?')
  await expect(page.locator('.reply').last()).toContainText('Answer from Example model')
  await expect(page.locator('.reply').last().locator('.citation')).toHaveCount(1)
  await page.locator('.reply').last().locator('.citation').click()
  await expect(current(page)).toHaveValue('4')
  await expect(page.locator('.hit.found').first()).toBeInViewport()
  await page.reload()
  await expect(page.locator('.model')).toContainText('Built-in agent')
  expect(requests).toHaveLength(2)
})

test('an unavailable Codex session shows recovery steps and stays local', async ({ page }) => {
  await page.route('**/__folio/codex/models', (r) =>
    r.fulfill({ status: 502, json: { error: 'Sign in using codex login.' } }),
  )
  await page.locator('.model').click()
  await button(page, 'ChatGPT via Codex').click()
  await expect(page.getByRole('status')).toContainText('codex login')
  await button(page, 'Close dialog').click()
  await expect(page.locator('.model')).toContainText('Built-in agent')
})

test('an interrupted request can be stopped without a partial answer', async ({ page }) => {
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/__folio/codex/models', (r) =>
    r.fulfill({ json: { models: [{ provider: 'codex', id: 'example', label: 'Example' }] } }),
  )
  await page.route('**/__folio/codex/answer', async (r) => {
    await hold
    await r.fulfill({ json: { parts: [] } })
  })
  await page.locator('.model').click()
  await button(page, 'ChatGPT via Codex').click()
  await button(page, 'Example').click()
  const sent = page.waitForRequest('**/__folio/codex/answer')
  try {
    await ask(page, 'What is a sound map?')
    await sent
    await button(page, 'Stop').click()
    await expect(button(page, 'Summarize document')).toBeVisible()
  } finally {
    release()
  }
  await expect(page.locator('.reply')).toHaveCount(0)
})

test('password retry, cancel and no readable text', async ({ page }) => {
  const file = page.locator('input[type=file]')
  await file.setInputFiles('tests/fixtures/locked.pdf')
  await page.getByPlaceholder('Password').fill('wrong')
  await button(page, 'Unlock').click()
  await expect(page.getByRole('dialog')).toContainText('Incorrect password')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.toast')).toHaveCount(0)
  await expect(button(page, 'Document menu')).toContainText('Silence')
  await file.setInputFiles('tests/fixtures/locked.pdf')
  await page.getByPlaceholder('Password').fill('folio-test')
  await button(page, 'Unlock').click()
  await expect(button(page, 'Document menu')).toContainText('locked.pdf')
  await button(page, 'Summarize document').click()
  await expect(page.locator('.reply')).toContainText('OCR')
})

test('selection, annotation editing, and local progress persistence', async ({ page }) => {
  const line = page
    .locator('.paper[data-page="1"] .textLayer span')
    .filter({ hasText: 'A field guide' })
    .first()
  await expect(line).toBeVisible()
  const pos = (await line.boundingBox())!
  await page.mouse.move(pos.x + 1, pos.y + pos.height / 2)
  await page.mouse.down()
  await page.mouse.move(pos.x + pos.width - 1, pos.y + pos.height / 2, { steps: 10 })
  await page.mouse.up()
  await button(page, 'Ask').click()
  await expect(page.locator('.clip')).toContainText('field guide')
  await ask(page, 'Explain this selection')
  await expect(page.locator('.citation')).toHaveText('Page 1')
  await ask(page, 'Bookmark the page about sound maps')
  await expect(page.locator('.reply').last()).toContainText('Bookmarked page 4.')
  await current(page).fill('4')
  await current(page).press('Enter')
  await expect(button(page, 'Remove bookmark')).toBeVisible()
  await page.reload()
  await expect(current(page)).toHaveValue('4')
  await expect(page.locator('.paper[data-page="4"] canvas[data-painted]')).toBeInViewport()
  await button(page, 'Add note').click()
  await page.locator('.paper[data-page="4"]').click({ position: { x: 50, y: 80 } })
  await page.getByLabel('Note', { exact: true }).fill('Test')
  await button(page, 'Save').click()
  await button(page, 'Edit note: Test').click()
  await button(page, 'Delete').click()
  await expect(page.locator('.pin')).toHaveCount(0)
})
