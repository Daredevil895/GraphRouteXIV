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

/** Locates a row by its options group name; returns the group, row and item wrapper. */
function rowFor(page: Page, name: string, index = 0) {
  const group = page.getByRole('group', { name }).nth(index)
  const row = group.locator('..')
  const item = row.locator('..')
  return { group, row, item }
}

test('pre-plan MANUAL defaults craftable rows to AUTO with prices, sources and recipe meta', async ({
  page,
}) => {
  await openPrePlanManual(page, ['Walnut Table'])

  // No Calculate was pressed: the panel is already visible in estimate mode.
  await expect(page.getByText('Market estimate before the first plan.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'What if' })).toHaveCount(0)
  await expect(page.getByText('Fixed: 0', { exact: true })).toBeVisible()
  await expect(
    page.getByText('Auto lets the solver decide. Buy and Craft are fixed for every Pareto plan.'),
  ).toBeVisible()

  const target = rowFor(page, 'Walnut Table')
  const auto = target.group.getByRole('button', { name: /^Auto/ })
  const buy = target.group.getByRole('button', { name: /^Buy/ })
  const craft = target.group.getByRole('button', { name: /^Craft/ })
  await expect(target.row).toHaveAttribute('data-kind', 'target')
  await expect(target.row).toHaveAttribute('data-mode', 'AUTO')
  await expect(target.row).not.toHaveAttribute('data-fixed', 'true')
  await expect(auto).toBeVisible()
  await expect(auto).toHaveAttribute('aria-pressed', 'true')
  await expect(auto).toContainText('Solver decides')
  await expect(auto).toHaveAttribute('title', /Auto lets the solver decide/)
  await expect(buy).toBeVisible()
  await expect(craft).toBeVisible()
  await expect(buy).toHaveAttribute('aria-pressed', 'false')
  await expect(craft).toHaveAttribute('aria-pressed', 'false')

  // Both priced options carry their own price and source info.
  await expect(buy).toContainText(/gil/)
  await expect(craft).toContainText(/gil/)
  await optionSources(buy)
  await optionSources(craft)

  // Non-HQ targets keep a static badge and no quality toggle.
  await expect(target.row.getByText('NQ', { exact: true })).toBeVisible()
  await expect(target.row.getByRole('radiogroup', { name: /Quality for/ })).toHaveCount(0)

  // AUTO/CRAFT rows show their recipe meta and nested rows recursively.
  await expect(target.item.getByText('Recipe: Walnut Table', { exact: true })).toBeVisible()
  await expect(
    target.item
      .getByText('Recipe: Walnut Table', { exact: true })
      .locator('..'),
  ).toContainText('Yield: 1 · Crafts: 1')

  const lumber = rowFor(page, 'Walnut Lumber')
  const lumberAuto = lumber.group.getByRole('button', { name: /^Auto/ })
  const lumberBuy = lumber.group.getByRole('button', { name: /^Buy/ })
  const lumberCraft = lumber.group.getByRole('button', { name: /^Craft/ })
  await expect(lumber.row).toHaveAttribute('data-kind', 'child')
  await expect(lumber.row).toHaveAttribute('data-mode', 'AUTO')
  await expect(lumber.row).not.toHaveAttribute('data-fixed', 'true')
  await expect(lumberAuto).toHaveAttribute('aria-pressed', 'true')
  await expect(lumberBuy).toHaveAttribute('aria-pressed', 'false')
  await expect(lumberCraft).toHaveAttribute('aria-pressed', 'false')
  await expect(lumberBuy).toContainText(/gil/)
  await expect(lumberCraft).toContainText(/gil/)
  await optionSources(lumberBuy)
  await optionSources(lumberCraft)

  // HQ-capable children keep the quality toggle.
  const lumberQuality = lumber.row.getByRole('radiogroup', {
    name: 'Quality for Walnut Lumber',
  })
  await expect(lumberQuality).toBeVisible()
  await expect(lumberQuality.getByRole('radio', { name: 'NQ' })).toBeChecked()
  await expect(lumberQuality.getByRole('radio', { name: 'HQ' })).not.toBeChecked()

  await expect(lumber.item.getByText('Recipe: Walnut Lumber', { exact: true })).toBeVisible()
  await expect(
    lumber.item
      .getByText('Recipe: Walnut Lumber', { exact: true })
      .locator('..'),
  ).toContainText('Yield: 1 · Crafts: 2')

  // Non-craftable ingredients show only the Buy option plus the gather badge.
  const raw = rowFor(page, 'Wind Shard')
  await expect(raw.row).toHaveAttribute('data-kind', 'child')
  await expect(raw.row).toHaveAttribute('data-mode', 'BUY')
  await expect(raw.row).not.toHaveAttribute('data-fixed', 'true')
  await expect(raw.group.getByRole('button', { name: /^Auto/ })).toHaveCount(0)
  await expect(raw.group.getByRole('button', { name: /^Craft/ })).toHaveCount(0)
  await expect(raw.group.getByRole('button', { name: /^Buy/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(raw.group.getByText('Buy (gather)')).toBeVisible()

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

  // The old recipe arrow/panel UI is gone; recipe meta is rendered inline.
  await expect(page.getByRole('button', { name: 'Recipe' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Recipe details' })).toHaveCount(0)
})

test('BUY hides descendants while AUTO and CRAFT restore them', async ({ page }) => {
  await openPrePlanManual(page, ['Walnut Table'])

  const target = rowFor(page, 'Walnut Table')
  const auto = target.group.getByRole('button', { name: /^Auto/ })
  const buy = target.group.getByRole('button', { name: /^Buy/ })
  const craft = target.group.getByRole('button', { name: /^Craft/ })

  await expect(page.getByRole('group', { name: 'Walnut Lumber' }).first()).toBeVisible()
  await expect(page.getByRole('group', { name: 'Steel Plate' }).first()).toBeVisible()

  await buy.click()
  await expect(buy).toHaveAttribute('aria-pressed', 'true')
  await expect(auto).toHaveAttribute('aria-pressed', 'false')
  await expect(craft).toHaveAttribute('aria-pressed', 'false')
  await expect(target.row).toHaveAttribute('data-mode', 'BUY')
  await expect(target.row).toHaveAttribute('data-fixed', 'true')
  await expect(page.getByText('Fixed: 1', { exact: true })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Walnut Lumber' })).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Steel Plate' })).toHaveCount(0)
  await expect(target.item.getByText('Recipe: Walnut Table', { exact: true })).toHaveCount(0)
  await expect(buy).toContainText(/gil/)
  await expect(craft).toContainText(/gil/)

  await auto.click()
  await expect(auto).toHaveAttribute('aria-pressed', 'true')
  await expect(target.row).toHaveAttribute('data-mode', 'AUTO')
  await expect(target.row).not.toHaveAttribute('data-fixed', 'true')
  await expect(page.getByText('Fixed: 0', { exact: true })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Walnut Lumber' }).first()).toBeVisible()
  await expect(target.item.getByText('Recipe: Walnut Table', { exact: true })).toBeVisible()

  await buy.click()
  await expect(page.getByRole('group', { name: 'Walnut Lumber' })).toHaveCount(0)
  await craft.click()
  await expect(craft).toHaveAttribute('aria-pressed', 'true')
  await expect(target.row).toHaveAttribute('data-mode', 'CRAFT')
  await expect(target.row).toHaveAttribute('data-fixed', 'true')
  await expect(page.getByRole('group', { name: 'Walnut Lumber' }).first()).toBeVisible()
})

test('fixed choices show a cue, count and dirty banner; AUTO unfixes and Reset clears', async ({
  page,
}) => {
  await openPrePlanManual(page, ['Walnut Table'])

  const target = rowFor(page, 'Walnut Table')
  const targetAuto = target.group.getByRole('button', { name: /^Auto/ })
  const targetCraft = target.group.getByRole('button', { name: /^Craft/ })
  const lumber = rowFor(page, 'Walnut Lumber')
  const lumberAuto = lumber.group.getByRole('button', { name: /^Auto/ })
  const lumberBuy = lumber.group.getByRole('button', { name: /^Buy/ })

  // Pre-plan fixing updates the row cue and header count without a dirty plan.
  await targetCraft.click()
  await expect(targetCraft).toHaveAttribute('aria-pressed', 'true')
  await expect(target.row).toHaveAttribute('data-mode', 'CRAFT')
  await expect(target.row).toHaveAttribute('data-fixed', 'true')
  await expect(page.getByText('Fixed: 1', { exact: true })).toBeVisible()
  await targetAuto.click()
  await expect(targetAuto).toHaveAttribute('aria-pressed', 'true')
  await expect(target.row).toHaveAttribute('data-mode', 'AUTO')
  await expect(target.row).not.toHaveAttribute('data-fixed', 'true')
  await expect(page.getByText('Fixed: 0', { exact: true })).toBeVisible()

  await lumberBuy.click()
  await expect(lumberBuy).toHaveAttribute('aria-pressed', 'true')
  await expect(lumber.row).toHaveAttribute('data-mode', 'BUY')
  await expect(lumber.row).toHaveAttribute('data-fixed', 'true')
  await expect(page.getByText('Fixed: 1', { exact: true })).toBeVisible()
  await lumberAuto.click()
  await expect(lumberAuto).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Fixed: 0', { exact: true })).toBeVisible()

  // With plans, fixing a row shows ManualPanel's own dirty banner.
  await page.getByRole('button', { name: 'Calculate plan' }).click()
  await expect(page.getByText(/Selected plan route:/)).toBeVisible({ timeout: 40_000 })

  await targetCraft.click()
  const dirty = page.getByRole('status').filter({ hasText: /Choices changed/ })
  await expect(dirty).toBeVisible()
  await expect(dirty.getByRole('button', { name: 'Recalculate' })).toBeVisible()
  await expect(page.getByText('Settings changed — recalculate the plan.')).toHaveCount(0)
  await expect(page.getByText('Fixed: 1', { exact: true })).toBeVisible()

  await lumberBuy.click()
  await expect(lumberBuy).toHaveAttribute('aria-pressed', 'true')
  await expect(lumber.row).toHaveAttribute('data-fixed', 'true')
  await expect(page.getByText('Fixed: 2', { exact: true })).toBeVisible()

  // Reset returns every row to AUTO, clears fixed choices and restores min total.
  const basisSummary = page.locator('summary').filter({ hasText: /Price basis/ })
  await basisSummary.click()
  await page.getByRole('radio', { name: 'Per-unit lots' }).check()
  await expect(basisSummary).toHaveText('Price basis: Per-unit lots')
  await page.getByRole('button', { name: 'Reset' }).click()

  await expect(targetAuto).toHaveAttribute('aria-pressed', 'true')
  await expect(targetCraft).toHaveAttribute('aria-pressed', 'false')
  await expect(target.row).toHaveAttribute('data-mode', 'AUTO')
  await expect(target.row).not.toHaveAttribute('data-fixed', 'true')
  await expect(page.getByText('Fixed: 0', { exact: true })).toBeVisible()
  await expect(basisSummary).toHaveText('Price basis: Min total')
  const resetLumber = rowFor(page, 'Walnut Lumber')
  await expect(resetLumber.group.getByRole('button', { name: /^Auto/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(resetLumber.row).toHaveAttribute('data-mode', 'AUTO')
  await expect(resetLumber.row).not.toHaveAttribute('data-fixed', 'true')
  await expect(page.getByRole('group', { name: 'Walnut Log' }).first()).toBeVisible()
})

test('deeper AUTO rows render recipe meta and HQ toggles at any depth', async ({ page }) => {
  await openPrePlanManual(page, ['Walnut Table'])

  const plate = rowFor(page, 'Steel Plate')
  await expect(plate.row).toHaveAttribute('data-kind', 'child')
  await expect(plate.row).toHaveAttribute('data-mode', 'AUTO')
  await expect(plate.group.getByRole('button', { name: /^Auto/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(plate.item.getByText('Recipe: Steel Plate', { exact: true })).toBeVisible()
  await expect(
    plate.item
      .getByText('Recipe: Steel Plate', { exact: true })
      .locator('..'),
  ).toContainText('Yield: 1 · Crafts: 2')

  const ingots = page.getByRole('group', { name: 'Steel Ingot' })
  await expect(ingots).toHaveCount(2)
  const firstIngot = rowFor(page, 'Steel Ingot', 0)
  const secondIngot = rowFor(page, 'Steel Ingot', 1)
  await expect(firstIngot.row).toHaveAttribute('data-mode', 'AUTO')
  await expect(secondIngot.row).toHaveAttribute('data-mode', 'AUTO')
  await expect(
    firstIngot.item
      .getByText('Recipe: Steel Ingot', { exact: true })
      .first()
      .locator('..'),
  ).toContainText('Yield: 1 · Crafts: 4')

  // The second Steel Ingot sits under Steel Rivets and has its own run count.
  const secondIngotMeta = secondIngot.item
    .getByText('Recipe: Steel Ingot', { exact: true })
    .last()
    .locator('..')
  await expect(secondIngotMeta).toContainText('Yield: 1 · Crafts: 2')

  const ingotToggle = firstIngot.row.getByRole('radiogroup', {
    name: 'Quality for Steel Ingot',
  })
  await expect(ingotToggle).toBeVisible()
  await expect(ingotToggle.getByRole('radio', { name: 'NQ' })).toBeChecked()
  const ingotHq = ingotToggle.getByRole('radio', { name: 'HQ' })
  const ingotNq = ingotToggle.getByRole('radio', { name: 'NQ' })
  await ingotHq.check()
  await expect(ingotHq).toBeChecked()
  await expect(ingotNq).not.toBeChecked()
  await ingotNq.check()
  await expect(ingotNq).toBeChecked()
  await expect(ingotHq).not.toBeChecked()

  // Non-HQ-capable shards keep a static NQ badge with no quality toggle.
  const shard = plate.item.getByRole('group', { name: /Shard/ }).first()
  const shardRow = shard.locator('..')
  await expect(shardRow.getByRole('radiogroup', { name: /Quality for/ })).toHaveCount(0)
  await expect(shardRow.getByText('NQ', { exact: true })).toBeVisible()
})

test('shared ingredient pools, also-target rows and calculation', async ({ page }) => {
  await openPrePlanManual(page, ['Walnut Table', 'Walnut Lumber'])
  await expect(page.getByText('Market estimate before the first plan.')).toBeVisible()

  // Fixing the parent to CRAFT pools the shared Lumber demand across the plan.
  const table = rowFor(page, 'Walnut Table')
  await table.group.getByRole('button', { name: /^Craft/ }).click()
  await expect(table.row).toHaveAttribute('data-mode', 'CRAFT')
  await expect(table.row).toHaveAttribute('data-fixed', 'true')

  const childLumber = page.getByRole('group', { name: 'Walnut Lumber' }).first()
  const targetLumber = page.getByRole('group', { name: 'Walnut Lumber' }).last()
  const childRow = childLumber.locator('..')
  const targetRow = targetLumber.locator('..')
  const childItem = childRow.locator('..')

  // Walnut Table needs 2 Walnut Lumber and the Walnut Lumber target needs 1.
  await expect(childRow.getByText('Across plan: 3')).toBeVisible()
  await expect(targetRow.getByText('Across plan: 3')).toBeVisible()

  // The nested Lumber row is also a target: disabled with a note and no toggle.
  await expect(childItem.getByText('Also a target — set it above.')).toBeVisible()
  await expect(childLumber.getByRole('button', { name: /^Auto/ })).toBeDisabled()
  await expect(childLumber.getByRole('button', { name: /^Buy/ })).toBeDisabled()
  await expect(childLumber.getByRole('button', { name: /^Craft/ })).toBeDisabled()
  await expect(childRow.getByRole('radiogroup', { name: /Quality for/ })).toHaveCount(0)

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
  await expect(page.getByText('Market estimate before the first plan.')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Manual choices' })).toBeVisible()
  await expect(table.group.getByRole('button', { name: /^Craft/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('CRAFT target choice persists after quantity change and recalculation', async ({ page }) => {
  await openPrePlanManual(page, ['Walnut Lumber'])

  const target = rowFor(page, 'Walnut Lumber')
  const craft = target.group.getByRole('button', { name: /^Craft/ })
  const auto = target.group.getByRole('button', { name: /^Auto/ })
  await expect(target.row).toHaveAttribute('data-mode', 'AUTO')
  await expect(auto).toHaveAttribute('aria-pressed', 'true')

  await craft.click()
  await expect(craft).toHaveAttribute('aria-pressed', 'true')
  await expect(target.row).toHaveAttribute('data-mode', 'CRAFT')
  await expect(target.row).toHaveAttribute('data-fixed', 'true')
  await expect(page.getByText('Fixed: 1', { exact: true })).toBeVisible()

  await page.getByRole('spinbutton', { name: 'Quantity: Walnut Lumber' }).fill('2')
  await page
    .getByRole('button', { name: /^(Calculate plan|Recalculate)$/ })
    .first()
    .click()
  await expect(page.getByText(/Selected plan route:/)).toBeVisible({
    timeout: 40_000,
  })

  await expect(target.group.getByRole('button', { name: /^Craft/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(target.row).toHaveAttribute('data-mode', 'CRAFT')
  await expect(target.row).toHaveAttribute('data-fixed', 'true')
  await expect(target.group.getByRole('button', { name: /^Buy/ })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Walnut Log' }).first()).toBeVisible()
  await expect(page.getByText('Fixed: 1', { exact: true })).toBeVisible()
})

test('fixed choices survive Pareto plan selection and drive recalculation', async ({ page }) => {
  await openPrePlanManual(page, ['Walnut Table'])

  const target = rowFor(page, 'Walnut Table')
  await target.group.getByRole('button', { name: /^Craft/ }).click()
  const lumber = rowFor(page, 'Walnut Lumber')
  await lumber.group.getByRole('button', { name: /^Buy/ }).click()
  await expect(page.getByText('Fixed: 2', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Calculate plan' }).click()
  await expect(page.getByText(/Selected plan route:/)).toBeVisible({ timeout: 40_000 })

  const expectFixedRows = async () => {
    await expect(target.row).toHaveAttribute('data-mode', 'CRAFT')
    await expect(target.row).toHaveAttribute('data-fixed', 'true')
    await expect(target.group.getByRole('button', { name: /^Craft/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.getByText('Fixed: 2', { exact: true })).toBeVisible()
    const fixedLumber = rowFor(page, 'Walnut Lumber')
    await expect(fixedLumber.row).toHaveAttribute('data-mode', 'BUY')
    await expect(fixedLumber.row).toHaveAttribute('data-fixed', 'true')
    await expect(fixedLumber.group.getByRole('button', { name: /^Buy/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.getByRole('group', { name: 'Walnut Log' })).toHaveCount(0)
  }

  await expectFixedRows()

  const planRadios = page.getByRole('radio', { name: /^Select plan / })
  await expect(planRadios.first()).toBeVisible()
  if ((await planRadios.count()) > 1) {
    await planRadios.nth(1).check()
    await expect(planRadios.nth(1)).toBeChecked()
  }
  await expectFixedRows()

  // Touch a fixed choice to mark the plan dirty, then recalculate with them.
  await target.group.getByRole('button', { name: /^Craft/ }).click()
  const dirty = page.getByRole('status').filter({ hasText: /Choices changed/ })
  await expect(dirty).toBeVisible()
  await dirty.getByRole('button', { name: 'Recalculate' }).click()
  await expect(dirty).toHaveCount(0, { timeout: 40_000 })
  await expect(page.getByText(/Selected plan route:/)).toBeVisible({ timeout: 40_000 })
  await expectFixedRows()
})
