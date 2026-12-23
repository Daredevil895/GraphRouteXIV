import { expect, test, type Page } from '@playwright/test'

test.use({ locale: 'en-US' })

async function addTarget(page: Page, name: string) {
  await page.getByRole('searchbox').fill('walnut')
  const add = page.getByRole('button', { name: `Add ${name}` })
  await expect(add).toBeVisible({ timeout: 15_000 })
  await add.click()
}

async function openPrePlanManual(page: Page, names: string[]) {
  await page.goto('/')
  for (const name of names) {
    await addTarget(page, name)
  }
  await page.getByRole('radio', { name: 'Manual' }).check()
  await expect(page.getByRole('heading', { name: 'Manual choices' })).toBeVisible({
    timeout: 15_000,
  })
}

async function optionSources(button: ReturnType<Page['locator']>) {
  const source = button.locator('[title]').first()
  await expect(source).toBeVisible()
  await expect(source).not.toHaveAttribute('title', '')
  return source
}

test('pre-plan MANUAL shows both prices, sources, estimate hint, basis and child recipes', async ({
  page,
}) => {
  await openPrePlanManual(page, ['Walnut Table'])

  // No Calculate was pressed: the panel is already visible in estimate mode.
  await expect(
    page.getByText('Market estimate before the first plan.'),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'What if' })).toHaveCount(0)

  const target = page.getByRole('group', { name: 'Walnut Table' })
  const buy = target.getByRole('button', { name: /^Buy/ })
  const craft = target.getByRole('button', { name: /^Craft/ })
  await expect(buy).toBeVisible()
  await expect(craft).toBeVisible()
  await expect(buy).toHaveAttribute('aria-pressed', 'false')
  await expect(craft).toHaveAttribute('aria-pressed', 'true')

  // Both options carry their own price and source info, not just the selected one.
  await expect(buy).toContainText(/gil/)
  await expect(craft).toContainText(/gil/)
  const buySource = await optionSources(buy)
  const craftSource = await optionSources(craft)
  await expect(buySource).not.toBeEmpty()
  await expect(craftSource).not.toBeEmpty()

  // Seeded child defaults to BUY, so both choices are visible there too.
  const child = page.getByRole('group', { name: 'Walnut Lumber' }).first()
  const childBuy = child.getByRole('button', { name: /^Buy/ })
  const childCraft = child.getByRole('button', { name: /^Craft/ })
  await expect(childBuy).toHaveAttribute('aria-pressed', 'true')
  await expect(childCraft).toHaveAttribute('aria-pressed', 'false')
  await expect(childBuy).toContainText(/gil/)
  await expect(childCraft).toContainText(/gil/)
  await optionSources(childBuy)
  await optionSources(childCraft)

  // Non-craftable ingredients show only the Buy option plus the gather badge.
  const raw = page.getByRole('group', { name: 'Wind Shard' }).first()
  await expect(raw.getByRole('button', { name: /^Buy/ })).toBeVisible()
  await expect(raw.getByRole('button', { name: /^Craft/ })).toHaveCount(0)
  await expect(raw.getByText('Buy (gather)')).toBeVisible()

  // Price basis lives in a closed details summary in the header.
  const basisSummary = page.locator('summary').filter({ hasText: /Price basis/ })
  await expect(basisSummary).toHaveText('Price basis: Min total')
  await expect(page.getByRole('radio', { name: 'Per-unit lots' })).not.toBeVisible()
  await basisSummary.click()
  const unitBasis = page.getByRole('radio', { name: 'Per-unit lots' })
  const minBasis = page.getByRole('radio', { name: 'Min total' })
  await unitBasis.check()
  await expect(basisSummary).toHaveText('Price basis: Per-unit lots')
  await minBasis.check()
  await expect(basisSummary).toHaveText('Price basis: Min total')

  // A CRAFT target has no recipe panel and no arrow/collapse control.
  const targetRow = target.locator('..')
  await expect(targetRow.getByRole('button', { name: 'Recipe' })).toHaveCount(0)
  await expect(targetRow.getByRole('region', { name: 'Recipe details' })).toHaveCount(0)

  // BUY child has no recipe arrow; switching it to CRAFT reveals one.
  const childRow = child.locator('..')
  await expect(childRow.getByRole('button', { name: 'Recipe' })).toHaveCount(0)
  await childCraft.click()
  await expect(childCraft).toHaveAttribute('aria-pressed', 'true')
  const childRecipe = childRow.getByRole('button', { name: 'Recipe' })
  await expect(childRecipe).toBeVisible()
  await childRecipe.click()
  await expect(childRecipe).toHaveAttribute('aria-expanded', 'true')

  const childPanelId = await childRecipe.getAttribute('aria-controls')
  expect(childPanelId).toBeTruthy()
  const childPanel = page.locator(`[id="${childPanelId}"]`)
  await expect(childPanel).toBeVisible()
  await expect(childPanel).toHaveAttribute('data-nested', 'true')
  await expect(childPanel.getByText('Recipe: Walnut Lumber')).toBeVisible()
  await expect(childPanel).toContainText(/Yield: \d+ · Crafts: \d+/)
  const logMaterial = childPanel.locator('li').filter({ hasText: 'Walnut Log' })
  await expect(logMaterial.locator('img')).toHaveAttribute('width', '42')
  await expect(logMaterial).toContainText('×6')
  await expect(logMaterial.getByText('NQ', { exact: true })).toBeVisible()
  await expect(childPanel.getByRole('radiogroup', { name: /Quality for/ })).toHaveCount(0)
  await expect(childPanel).toContainText('Walnut Log')
  await expect(childPanel).toContainText('Wind Shard')
  await expect(childPanel).not.toContainText('Buy lots')
  await expect(childPanel).not.toContainText('Craft total')

  // Switching the child back to BUY removes its recipe button and panel.
  await childBuy.click()
  await expect(childBuy).toHaveAttribute('aria-pressed', 'true')
  await expect(childRow.getByRole('button', { name: 'Recipe' })).toHaveCount(0)
  await expect(childPanel).toHaveCount(0)

  // BUY hides direct children; CRAFT restores them. The target has no recipe panel.
  await buy.click()
  await expect(buy).toHaveAttribute('aria-pressed', 'true')
  await expect(targetRow.getByRole('button', { name: 'Recipe' })).toHaveCount(0)
  await expect(targetRow.getByRole('region', { name: 'Recipe details' })).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Walnut Lumber' })).toHaveCount(0)
  await expect(buy).toContainText(/gil/)
  await expect(craft).toContainText(/gil/)
  await craft.click()
  await expect(craft).toHaveAttribute('aria-pressed', 'true')
  await expect(targetRow.getByRole('button', { name: 'Recipe' })).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Walnut Lumber' }).first()).toBeVisible()
})

test('child mode changes update the parent Craft estimate and show the dirty banner', async ({
  page,
}) => {
  await openPrePlanManual(page, ['Walnut Table'])
  await page.getByRole('button', { name: 'Calculate plan' }).click()
  await expect(page.getByText(/Selected plan route:/)).toBeVisible({
    timeout: 40_000,
  })

  const target = page.getByRole('group', { name: 'Walnut Table' })
  const targetCraft = target.getByRole('button', { name: /^Craft/ })
  const original = await targetCraft.textContent()
  expect(original).toMatch(/Craft/)

  const child = page.getByRole('group', { name: 'Walnut Lumber' }).first()
  await child.getByRole('button', { name: /^Craft/ }).click()
  await expect(child.getByRole('button', { name: /^Craft/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(targetCraft).not.toHaveText(original ?? '')
  const status = page.getByRole('status').filter({ hasText: /Choices changed/ })
  await expect(status).toBeVisible()
  await expect(status.getByRole('button', { name: 'Recalculate' })).toBeVisible()

  await child.getByRole('button', { name: /^Buy/ }).click()
  await expect(child.getByRole('button', { name: /^Buy/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(targetCraft).toHaveText(original ?? '')
})

test('shared ingredient pools demand and shows the same price and pool badge', async ({
  page,
}) => {
  await openPrePlanManual(page, ['Walnut Table', 'Walnut Lumber'])
  await expect(
    page.getByText('Market estimate before the first plan.'),
  ).toBeVisible()

  const childLumber = page.getByRole('group', { name: 'Walnut Lumber' }).first()
  const targetLumber = page.getByRole('group', { name: 'Walnut Lumber' }).last()
  const childRow = childLumber.locator('..')
  const targetRow = targetLumber.locator('..')

  // CRAFT targets have no recipe panel and no arrow.
  const tableTargetRow = page.getByRole('group', { name: 'Walnut Table' }).locator('..')
  for (const row of [tableTargetRow, targetRow]) {
    await expect(row.getByRole('region', { name: 'Recipe details' })).toHaveCount(0)
    await expect(row.getByRole('button', { name: 'Recipe' })).toHaveCount(0)
  }

  // Walnut Table needs 2 Walnut Lumber and the Walnut Lumber target needs 1.
  await expect(childRow.getByText('Across plan: 3')).toBeVisible()
  await expect(targetRow.getByText('Across plan: 3')).toBeVisible()
  const childItem = childLumber.locator('../..')
  await expect(childItem.getByText('Also a target — set it above.')).toBeVisible()
  await expect(childItem.getByRole('button', { name: /^Buy/ })).toBeDisabled()
  await expect(childItem.getByRole('button', { name: /^Craft/ })).toBeDisabled()
  await expect(childRow.getByRole('radiogroup', { name: 'Quality for Walnut Lumber' })).toHaveCount(0)

  const childBuy = childLumber.getByRole('button', { name: /^Buy/ })
  const targetBuy = targetLumber.getByRole('button', { name: /^Buy/ })
  await expect(childBuy).toContainText(/gil/)
  await expect(targetBuy).toContainText(/gil/)
  expect(await childBuy.textContent()).toBe(await targetBuy.textContent())

  // Calculating produces a plan; the header switches to the selected plan's route.
  await page.getByRole('button', { name: 'Calculate plan' }).click()
  await expect(page.getByText(/Selected plan route:/)).toBeVisible({
    timeout: 40_000,
  })
  await expect(
    page.getByText('Market estimate before the first plan.'),
  ).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Manual choices' })).toBeVisible()
})

test('CRAFT choice persists after quantity change and recalculation', async ({ page }) => {
  await openPrePlanManual(page, ['Walnut Lumber'])

  const target = page.getByRole('group', { name: 'Walnut Lumber' })
  await expect(target.getByRole('button', { name: /^Craft/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('spinbutton', { name: 'Quantity: Walnut Lumber' }).fill('2')
  await page
    .getByRole('button', { name: /^(Calculate plan|Recalculate)$/ })
    .first()
    .click()
  await expect(page.getByText(/Selected plan route:/)).toBeVisible({
    timeout: 40_000,
  })

  await expect(target.getByRole('button', { name: /^Craft/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(target.getByRole('button', { name: /^Buy/ })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Walnut Log' }).first()).toBeVisible()
})

test('HQ/NQ toggle on a visible direct-child row', async ({ page }) => {
  await openPrePlanManual(page, ['Walnut Table'])

  const child = page.getByRole('group', { name: 'Walnut Lumber' }).first()
  const childRow = child.locator('..')
  const toggle = childRow.getByRole('radiogroup', { name: 'Quality for Walnut Lumber' })
  const nq = toggle.getByRole('radio', { name: 'NQ' })
  const hq = toggle.getByRole('radio', { name: 'HQ' })
  await expect(toggle).toBeVisible()
  await expect(nq).toBeChecked()
  await expect(hq).not.toBeChecked()

  // Non-HQ-capable child rows keep a static badge and gain no toggle.
  const shardRow = page.getByRole('group', { name: 'Wind Shard' }).first().locator('..')
  await expect(shardRow.getByRole('radiogroup', { name: /Quality for/ })).toHaveCount(0)
  await expect(shardRow.getByText('NQ', { exact: true })).toBeVisible()

  const targetRow = page.getByRole('group', { name: 'Walnut Table' }).locator('..')
  await expect(targetRow.getByRole('region', { name: 'Recipe details' })).toHaveCount(0)

  await hq.check()
  await expect(hq).toBeChecked()
  await expect(nq).not.toBeChecked()

  await nq.check()
  await expect(nq).toBeChecked()
  await expect(hq).not.toBeChecked()
})

test('nested child recipe toggles a deeper HQ-capable material', async ({ page }) => {
  await openPrePlanManual(page, ['Walnut Table'])

  const plate = page.getByRole('group', { name: 'Steel Plate' }).first()
  await plate.getByRole('button', { name: /^Craft/ }).click()
  const plateRow = plate.locator('..')
  const recipeButton = plateRow.getByRole('button', { name: 'Recipe' })
  await expect(recipeButton).toBeVisible()
  await recipeButton.click()
  const panelId = await recipeButton.getAttribute('aria-controls')
  expect(panelId).toBeTruthy()
  const panel = page.locator(`[id="${panelId}"]`)
  await expect(panel).toHaveAttribute('data-nested', 'true')
  await expect(panel.getByText('Recipe: Steel Plate')).toBeVisible()

  const ingot = panel.locator('li').filter({ hasText: 'Steel Ingot' })
  await expect(ingot.locator('img')).toHaveAttribute('width', '42')
  const ingotToggle = ingot.getByRole('radiogroup', { name: 'Quality for Steel Ingot' })
  await expect(ingotToggle).toBeVisible()
  await expect(ingotToggle.getByRole('radio', { name: 'NQ' })).toBeChecked()
  await ingotToggle.getByRole('radio', { name: 'HQ' }).check()
  await expect(ingotToggle.getByRole('radio', { name: 'HQ' })).toBeChecked()
  await expect(ingotToggle.getByRole('radio', { name: 'NQ' })).not.toBeChecked()

  const shard = panel.locator('li').filter({ hasText: /Shard/ }).first()
  await expect(shard.getByRole('radiogroup', { name: /Quality for/ })).toHaveCount(0)
  await expect(shard.getByText('NQ', { exact: true })).toBeVisible()

  // Reopening the nested recipe keeps the toggled HQ state.
  await recipeButton.click()
  await expect(panel).toHaveCount(0)
  await recipeButton.click()
  const reopenedId = await recipeButton.getAttribute('aria-controls')
  const reopened = page.locator(`[id="${reopenedId}"]`)
  const reopenedIngot = reopened.locator('li').filter({ hasText: 'Steel Ingot' })
  await expect(reopenedIngot.getByRole('radio', { name: 'HQ' })).toBeChecked()
})
