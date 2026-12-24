import { expect, test } from '@playwright/test'

// OS preferences are deliberately the opposite of the app defaults: the app
// must start in English and in the dark theme until the user changes it.
test.use({ locale: 'ru-RU', colorScheme: 'light' })

test('starts in English, dark theme, with the Graph Route XIV name', async ({ page }) => {
  await page.goto('/')

  await expect(page).toHaveTitle('Graph Route XIV')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByRole('heading', { name: 'Add items' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Calculate plan' })).toBeVisible()
  const privacy = page.getByRole('link', { name: 'Privacy' })
  await expect(privacy).toHaveAttribute('href', '/privacy')
  await expect(privacy).not.toHaveAttribute('target')
})

test('How it works tab explains the interface and returns to the planner', async ({ page }) => {
  await page.goto('/')

  await page.getByRole('button', { name: 'How it works' }).click()
  await expect(page.getByRole('heading', { name: 'How it works', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Getting started' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Manual choices' })).toBeVisible()

  await page.getByRole('button', { name: 'Back to planner' }).click()
  await expect(page.getByRole('heading', { name: 'Add items' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'How it works' })).not.toHaveAttribute(
    'aria-current',
    'page',
  )
})

test('the privacy page renders at /privacy with the app palette and no raw HTML', async ({
  page,
}) => {
  const response = await page.goto('/privacy')

  expect(response?.status()).toBe(200)
  await expect(page).toHaveTitle('Privacy Policy — Graph Route XIV')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByRole('heading', { name: 'Privacy Policy', exact: true })).toBeVisible()
  await expect(page.getByText('localStorage keeps your interface preferences')).toBeVisible()
  await expect(page.getByRole('link', { name: /Back to the app/ })).toHaveCount(2)

  const body = await page.locator('body').innerText()
  expect(body).not.toContain('<html')
  expect(body).not.toContain('</body')
  expect(body).not.toContain('<section')
})
