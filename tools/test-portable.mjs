import { chromium } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => { errors.push(error.message); console.error(error.stack || error.message) })
  page.on('console', message => { if (message.type() === 'error') console.error(message.text()) })
  await page.goto(pathToFileURL(resolve('dist-portable/index.html')).href)
  assert.deepEqual(errors, [])
  await page.locator('#app h1').waitFor()
  assert.match(await page.locator('#app h1').innerText(), /LPZ Recorder Tools/)
  assert.equal(new URL(page.url()).protocol, 'file:')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
