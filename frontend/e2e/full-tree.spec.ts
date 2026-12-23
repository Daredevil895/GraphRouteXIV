import { expect, test } from '@playwright/test'

test.use({
  locale: 'en-US',
  permissions: ['clipboard-read', 'clipboard-write'],
})

test('FULL_TREE crafts the whole recipe tree', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('searchbox').fill('walnut table')
  await page.getByRole('button', { name: 'Add Walnut Table' }).click()
  await page.getByRole('radio', { name: 'Full tree' }).check()
  await page.getByRole('button', { name: 'Calculate plan' }).click()

  await expect(page.getByRole('button', { name: 'Copy list' })).toBeVisible({
    timeout: 60_000,
  })
  await page.getByRole('button', { name: 'Copy list' }).click()

  const copyText = await page.evaluate(() => navigator.clipboard.readText())
  expect(copyText).toContain('Walnut Table ×1')
  expect(copyText).toContain('Walnut Lumber ×2')
  expect(copyText).toContain('Steel Plate ×2')
  expect(copyText).toContain('Steel Rivets ×2')
  expect(copyText).toContain('Steel Ingot ×6')
})
