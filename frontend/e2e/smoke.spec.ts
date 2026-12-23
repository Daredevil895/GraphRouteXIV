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

test('HQ target shows quality badges and the manual panel', async ({ page }) => {
  await page.goto('/')

  const search = page.getByRole('searchbox')
  await search.fill('walnut')
  await page.getByRole('button', { name: 'Add Walnut Lumber' }).click()

  await page.getByRole('radio', { name: 'HQ' }).first().check()
  // The manual panel only renders for the Manual craft strategy.
  await page.getByRole('radio', { name: 'Manual' }).check()
  await page.getByRole('button', { name: 'Calculate plan' }).click()

  await expect(page.locator('span.badgeHq').first()).toBeVisible({ timeout: 40_000 })
  await expect(page.getByRole('heading', { name: 'Manual choices' })).toBeVisible({
    timeout: 40_000,
  })

  // Drop the per-target Mode select: choosing Craft in the panel reveals direct ingredients.
  await page
    .getByRole('group', { name: 'Walnut Lumber' })
    .getByRole('button', { name: /^Craft/ })
    .click()
  await expect(page.getByRole('group', { name: 'Walnut Log' }).first()).toBeVisible({
    timeout: 40_000,
  })
})

test('NPC vendor purchases show the NPC and zone', async ({ page }) => {
  await page.goto('/')

  const search = page.getByRole('searchbox')
  await search.fill('gysahl')
  await page.getByRole('button', { name: 'Add Gysahl Greens', exact: true }).click()

  await page.getByRole('button', { name: 'Calculate plan' }).click()

  await expect(page.getByText('NPC vendors')).toBeVisible({ timeout: 40_000 })

  // Any vendor is fine: check that the location subline renders, not the NPC name.
  const location = page.getByTestId('purchase-location').first()
  await expect(location).toBeVisible({ timeout: 40_000 })
  await expect(location).toContainText(' · ')
  await expect(location).toContainText(/\d+\.\d{2} \/ \d+\.\d{2}/)
})

test('TARGET_ONLY missing items offers a craft fallback', async ({ page }) => {
  await page.route('**/api/v1/plans/model', async (route) => {
    const body = route.request().postData() ?? ''
    if (body.includes('TARGET_ONLY')) {
      await route.fulfill({
        status: 422,
        contentType: 'application/problem+json',
        body: JSON.stringify({
          status: 422,
          code: 'items_unavailable',
          detail: 'Some required items are not available',
          items: [
            {
              itemId: 200,
              name: 'Missing Ingredient',
              reason: 'NO_MARKET_OR_VENDOR',
              hq: false,
            },
          ],
          canCraftFallback: true,
        }),
      })
      return
    }
    await route.continue()
  })

  await page.goto('/')
  await page.getByRole('searchbox').fill('walnut')
  await page.getByRole('button', { name: 'Add Walnut Lumber' }).click()
  await page.getByRole('radio', { name: /Target only/ }).check()
  await page.getByRole('button', { name: 'Calculate plan' }).click()

  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText('Missing Ingredient')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Craft missing items' })).toBeVisible()
})
