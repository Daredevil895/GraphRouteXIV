import { expect, test } from '@playwright/test'

test.use({ locale: 'en-US' })

test('targets and the last plan survive a page reload', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('searchbox').fill('walnut')
  await page.getByRole('button', { name: 'Add Walnut Lumber' }).click()
  await page.getByRole('button', { name: 'Calculate plan' }).click()

  await expect(page.getByRole('button', { name: 'Copy list' })).toBeVisible({
    timeout: 40_000,
  })
  const totalBefore = await page.getByText(/gil/).first().textContent()

  await page.reload()

  await expect(page.getByText('Walnut Lumber').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy list' })).toBeVisible()
  await expect(page.getByText('Restored from this browser — prices may be outdated.')).toBeVisible()
  await expect(page.getByText(/gil/).first()).toHaveText(totalBefore ?? '')
})

test('manual choices and the manual panel survive a page reload', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('searchbox').fill('walnut')
  await page.getByRole('button', { name: 'Add Walnut Lumber' }).click()
  await page.getByRole('radio', { name: 'Manual' }).check()
  await page.getByRole('button', { name: 'Calculate plan' }).click()
  await expect(page.getByRole('heading', { name: 'Manual choices' })).toBeVisible({
    timeout: 40_000,
  })

  const target = page.getByRole('group', { name: 'Walnut Lumber' })
  await target.getByRole('button', { name: /^Craft/ }).click()
  await expect(page.getByRole('group', { name: 'Walnut Log' }).first()).toBeVisible()

  await page.reload()

  await expect(page.getByRole('heading', { name: 'Manual choices' })).toBeVisible()
  await expect(
    page.getByRole('group', { name: 'Walnut Lumber' }).getByRole('button', { name: /^Craft/ }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('group', { name: 'Walnut Log' }).first()).toBeVisible()
})
