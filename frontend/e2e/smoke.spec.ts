import { expect, test } from '@playwright/test'

test('search, add a target, calculate and show copy action', async ({ page }) => {
  await page.goto('/')

  const search = page.getByRole('searchbox')
  await search.fill('walnut')

  const addButton = page.getByRole('button', { name: 'Add Walnut Lumber' })
  await expect(addButton).toBeVisible({ timeout: 15_000 })
  await addButton.click()

  await page.getByRole('button', { name: 'Calculate plan' }).click()

  await expect(page.getByRole('button', { name: 'Copy list' })).toBeVisible({ timeout: 40_000 })
  await expect(page.getByTestId('price-freshness').first()).toBeVisible()
  await expect(page.getByText(/Plan computed/).first()).toBeVisible()
})
