import { test, expect, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { readFile } from 'node:fs/promises'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const text = (page: Page) => page.locator('.paper[data-page="1"] .textLayer')
async function upload(page: Page) {
  const pdf = await PDFDocument.create()
  pdf.addPage([600, 720]).drawText('The orange train departs from Paris.', { x: 32, y: 570, size: 22 })
  const buffer = Buffer.from(await pdf.save())
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'Trip.pdf', mimeType: 'application/pdf', buffer })
  await expect(text(page)).toContainText('Paris')
  await expect(button(page, 'Summarize document')).toBeEnabled()
  return buffer
}
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw err
  })
  await page.goto('/')
  await expect(button(page, 'Summarize document')).toBeEnabled({ timeout: 30000 })
})
async function suggest(page: Page, request: string) {
  await page.getByLabel('Describe your edit').fill(request)
  await button(page, 'Suggest changes').click()
  await expect(button(page, 'Apply to PDF')).toBeVisible()
}

test('direct edit, review, undo, redo, unchanged original and reopened copy', async ({ page }) => {
  const original = await upload(page)
  await button(page, 'Edit PDF').click()
  await suggest(page, 'Replace "Paris" with "London"')
  await expect(text(page)).toContainText('Paris')
  await button(page, 'Discard').click()
  await expect(text(page)).toContainText('Paris')
  await suggest(page, 'Replace "Paris" with "London"')
  await page.getByLabel('Replacement').fill('Berlin')
  await button(page, 'Apply to PDF').click()
  await expect(text(page)).toContainText('Berlin', { timeout: 20000 })
  await expect(text(page)).not.toContainText('Paris')
  await button(page, 'Undo PDF edit').click()
  await expect(text(page)).toContainText('Paris')
  await button(page, 'Redo PDF edit').click()
  await expect(text(page)).toContainText('Berlin')
  await button(page, 'Document menu').click()
  const originalDownload = page.waitForEvent('download')
  await button(page, 'Download original').click()
  expect((await readFile(await (await originalDownload).path())).equals(original)).toBe(true)
  const download = page.waitForEvent('download')
  await button(page, 'Save PDF').click()
  const saved = await download
  // WebKit on Linux converts spaces in suggested download names to underscores.
  const name = saved.suggestedFilename()
  expect(['Trip - edited.pdf', 'Trip_-_edited.pdf']).toContain(name)
  await page
    .locator('input[type=file]')
    .setInputFiles({
      name,
      mimeType: 'application/pdf',
      buffer: await readFile(await saved.path()),
    })
  await expect(button(page, 'Document menu')).toHaveText(name)
  await expect(text(page)).toContainText('Berlin')
  await button(page, 'Search document').click()
  await page.getByLabel('Find in PDF').fill('Paris')
  await expect(page.locator('.find-box [role=status]')).toHaveText('No results')
  await page.getByLabel('Find in PDF').fill('Berlin')
  await expect(page.locator('.hit.found').first()).toBeInViewport()
})

test('Codex can rewrite a selection, then answer and cite the revised page', async ({ page }) => {
  await upload(page)
  const calls: string[] = []
  await page.route('**/__folio/codex/**', async (route) => {
    const action = route.request().url().split('/').at(-1)!
    const data = route.request().postDataJSON()
    calls.push(action)
    if (action === 'models')
      return route.fulfill({
        json: { models: [{ provider: 'codex', id: 'example', label: 'Example' }] },
      })
    if (action === 'edit') {
      expect(data.evidence).toEqual([{ page: 1, text: 'Paris' }])
      return route.fulfill({ json: { edits: [{ page: 1, before: 'Paris', after: 'Venice' }] } })
    }
    expect(data.evidence[0].text).toContain('Venice')
    expect(JSON.stringify(data)).not.toContain('Paris')
    return route.fulfill({
      json: { parts: [{ page: 1, quote: 'departs from Venice', answer: 'It leaves from Venice.' }] },
    })
  })
  await page.locator('.model').click()
  await button(page, 'ChatGPT via Codex').click()
  await button(page, 'Example').click()
  const pos = await text(page)
    .locator('span')
    .filter({ hasText: 'Paris' })
    .first()
    .evaluate((span) => {
      const start = span.textContent!.indexOf('Paris')
      const r = new Range()
      r.setStart(span.firstChild!, start)
      r.setEnd(span.firstChild!, start + 5)
      const b = r.getBoundingClientRect()
      return { x: b.x + 1, right: b.right - 1, y: b.y + b.height / 2 }
    })
  await page.mouse.move(pos.x, pos.y)
  await page.mouse.down()
  await page.mouse.move(pos.right, pos.y, { steps: 10 })
  await page.mouse.up()
  await button(page, 'Edit').click()
  await suggest(page, 'Change this to an Italian city')
  await expect(page.getByLabel('Replacement')).toHaveValue('Venice')
  await button(page, 'Apply to PDF').click()
  await expect(text(page)).toContainText('Venice', { timeout: 20000 })
  await page.getByLabel('Ask a question').fill('Where does the train leave from?')
  await button(page, 'Send question').click()
  await expect(page.locator('.reply')).toContainText('It leaves from Venice.')
  await page.locator('.citation').first().click()
  await expect(page.locator('.hit.found').first()).toBeInViewport()
  expect(calls).toEqual(['models', 'edit', 'answer'])
})

test('Ollama proposal cannot replace unrelated passages or bypass review', async ({ page }) => {
  await upload(page)
  await page.route('http://127.0.0.1:11434/api/**', async (route) => {
    const url = route.request().url()
    if (url.endsWith('tags')) return route.fulfill({ json: { models: [{ name: 'example' }] } })
    if (url.endsWith('show')) return route.fulfill({ json: { capabilities: ['completion'] } })
    expect(route.request().postDataJSON().format.required).toEqual(['edits'])
    await route.fulfill({
      json: {
        done: true,
        message: {
          content: JSON.stringify({
            edits: [{ page: 1, before: 'The orange train', after: 'The red boat' }],
          }),
        },
      },
    })
  })
  await page.locator('.model').click()
  await button(page, 'Ollama').click()
  await button(page, 'example').click()
  await page.getByLabel('Ask a question').fill('Replace "Paris" with "Lyon"')
  await button(page, 'Send question').click()
  await expect(page.getByLabel('Replacement')).toHaveValue('Lyon')
  await expect(text(page)).toContainText('Paris')
  await page.getByLabel('Replacement').fill('Many words '.repeat(60))
  await button(page, 'Apply to PDF').click()
  await expect(page.getByRole('alert')).toContainText('too long', { timeout: 20000 })
  await expect(text(page)).toContainText('Paris')
  await page.getByLabel('Replacement').fill('Lyon')
  await button(page, 'Apply to PDF').click()
  await expect(text(page)).toContainText('The orange train departs from Lyon.')
})
