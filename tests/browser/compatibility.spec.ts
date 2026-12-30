import { expect, test } from '@playwright/test'

for (const legacy of [false, true]) {
  test(`monitoring and archive calendar (${legacy ? 'without newer APIs' : 'browser APIs'})`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    if (legacy) await page.addInitScript(() => {
      Reflect.deleteProperty(URL, 'parse')
      Reflect.deleteProperty(AbortSignal, 'any')
      Reflect.deleteProperty(AbortSignal, 'timeout')
      Reflect.deleteProperty(HTMLElement.prototype, 'showPopover')
      Reflect.deleteProperty(HTMLElement.prototype, 'hidePopover')
      const matches = Element.prototype.matches
      Element.prototype.matches = function (selector) {
        if (selector.includes(':popover-open')) throw new DOMException('Unsupported selector', 'SyntaxError')
        return matches.call(this, selector)
      }
    })
    await page.route('http://recorder.test/**', route => route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ channels: [{
        Number: '1', channelName: 'Compatibility test', channelValue: '12.3', channelUnits: 'bar',
      }] }),
    }))
    await page.goto('/')
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(page.locator('#recorder-address')).toHaveCSS('border-top-style', 'solid')
      await expect(page.locator('.status-badge')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    }
    await page.locator('#recorder-address').fill('http://recorder.test')
    await page.getByRole('button', { name: 'Запустити', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Канал 1 — Compatibility test', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Призупинити', exact: true }).click()
    await page.getByRole('link', { name: 'Архів', exact: true }).click()
    await page.getByRole('button', { name: 'Отримати з реєстратора', exact: true }).click()
    const dialog = page.locator('dialog[open]')
    const trigger = dialog.getByRole('button', { name: 'Вибрати дату й час' }).first()
    const picker = dialog.locator('.date-time-picker').first()
    await expect(picker).not.toBeVisible()
    // Resize and scroll used to throw even while the calendar was closed.
    await page.setViewportSize({ width: 900, height: 800 })
    await trigger.click()
    await expect(picker).toBeVisible()
    await picker.locator('.calendar-day').first().click()
    await expect(dialog.locator('[data-part="year"]').first()).not.toHaveValue('')
    await page.keyboard.press('Escape')
    await expect(picker).not.toBeVisible()
    await expect(dialog).toBeVisible()
    await trigger.click()
    await expect(picker).toBeVisible()
    await dialog.locator('h2').click()
    await expect(picker).not.toBeVisible()
    await dialog.getByRole('button', { name: 'Закрити', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    expect(errors).toEqual([])
  })
}
