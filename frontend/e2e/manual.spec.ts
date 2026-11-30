import { expect, test } from '@playwright/test'

test.use({ locale: 'en-US' })

async function openManualRecipe(page: import('@playwright/test').Page) {
  await page.goto('/')
  await page.getByRole('searchbox').fill('walnut')
  const add = page.getByRole('button', { name: 'Add Walnut Lumber' })
  await expect(add).toBeVisible({ timeout: 15_000 })
  await add.click()

  await page.getByRole('radio', { name: 'Manual' }).check()
  await page.getByRole('combobox', { name: 'Mode: Walnut Lumber' }).selectOption('CRAFT')
  await page.getByRole('button', { name: /^(Calculate plan|Recalculate)$/ }).click()
  await expect(page.getByRole('heading', { name: 'Recipe' })).toBeVisible({
    timeout: 40_000,
  })
}

test('MANUAL shows both price variants, lot details and no What-if', async ({ page }) => {
  await openManualRecipe(page)

  await expect(page.getByText('Craft price').first()).toBeVisible()
  await expect(page.getByText('Min total').first()).toBeVisible()
  await expect(page.getByText('Per-unit lots').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'What if' })).toHaveCount(0)

  // Scope to the Ingredient list so the target's own Price details cannot match.
  const ingredients = page
    .locator('details')
    .filter({ has: page.getByText(/Ingredients \(\d+\)/) })
  await page.getByText(/Ingredients \(\d+\)/).first().click()

  const ingredient = ingredients.getByRole('listitem').filter({ hasText: 'Walnut Log' })
  await expect(ingredient).toHaveCount(1)
  await ingredient.getByText('Price details').click()

  const lot = ingredient.getByRole('listitem').filter({ hasText: /×\d+/ }).first()
  await expect(lot).toBeVisible()
  await expect(lot).toContainText(/×\d+/)
  await expect(lot).toContainText(/gil/)
})

test('MANUAL keeps the target CRAFT lock after quantity change and recalculation', async ({
  page,
}) => {
  await openManualRecipe(page)

  const mode = page.getByRole('combobox', { name: 'Mode: Walnut Lumber' })
  await page.getByRole('spinbutton', { name: 'Quantity: Walnut Lumber' }).fill('2')
  await page.getByRole('button', { name: /^(Calculate plan|Recalculate)$/ }).click()
  await expect(page.getByRole('heading', { name: 'Recipe' })).toBeVisible({
    timeout: 40_000,
  })

  await expect(mode).toHaveValue('CRAFT')
  await expect(page.getByText('Craft price').first()).toBeVisible()
})
