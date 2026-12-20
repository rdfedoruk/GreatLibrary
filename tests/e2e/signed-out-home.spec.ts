import { expect, test } from '@playwright/test'
import { cleanUp, seedProfile, seedSubmission, tagSubmission } from './helpers'

// Covers the signed-out lines of view-the-submission-list and submit-a-link.
test.describe('the home page, signed out', () => {
  // An entry of its own, so these don't depend on what else is in the library.
  const entry = `A signed-out look ${crypto.randomUUID().slice(0, 8)}`

  test.beforeAll(async () => {
    const id = await seedSubmission(await seedProfile('Journey Host'), entry)
    await tagSubmission(id, 'ITSM')
  })

  test.afterAll(cleanUp)

  test('shows the library and offers a way to sign in', async ({ page }) => {
    await page.goto('/')

    await expect(page.getByRole('heading', { name: 'The Great Library' })).toBeVisible()

    // The list resolves to something real — entries, or an honest empty
    // message — rather than sitting on "Loading…" or failing to load.
    await expect(page.getByText('Loading the library…')).toHaveCount(0, { timeout: 15000 })
    await expect(page.getByText(/Couldn’t load the library/)).toHaveCount(0)

    const list = page.getByRole('region', { name: 'Submissions' })
    const emptyMessage = page.locator('.submission-status')
    await expect(list.or(emptyMessage).first()).toBeVisible()

    // Signing in waits behind one quiet button, so the page leads with the
    // library; opening it shows both ways in, and Escape puts it away.
    await expect(page.getByPlaceholder('you@example.com')).toHaveCount(0)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible()
    await expect(page.getByPlaceholder('you@example.com')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByPlaceholder('you@example.com')).toHaveCount(0)
  })

  // Signed out there is nothing to press, so votes read as plain text.
  test('shows each entry’s votes as text, not buttons', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText('Loading the library…')).toHaveCount(0, { timeout: 15000 })
    const card = page.locator('.submission-card').filter({ hasText: entry })

    await expect(card.getByText(/^-?\d+ votes?$/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Upvote' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Downvote' })).toHaveCount(0)
  })

  // Under the empty search box, the most-used topic tags; one click searches
  // by it, and the row steps aside once a search is under way.
  test('offers popular tags to search by', async ({ page }) => {
    await page.goto('/')
    const popular = page.getByRole('group', { name: 'Popular tags' })
    await expect(popular).toBeVisible({ timeout: 15000 })

    const chips = popular.getByRole('button')
    expect(await chips.count()).toBeGreaterThan(0)
    expect(await chips.count()).toBeLessThanOrEqual(8)

    const name = (await chips.first().textContent())!.trim()
    await chips.first().click()

    await expect(
      page.getByRole('button', { name: `Remove tag ${name} from the search` }),
    ).toBeVisible()
    await expect(page).toHaveURL(/\?tag=/)
    await expect(popular).toHaveCount(0)
  })

  test('offers no way to submit content', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('button', { name: 'Submit content' })).toHaveCount(0)
  })

  // Signed out there is nothing to post with, so this walks to the discussion
  // and checks what a visitor is and isn't offered.
  test('leads from an entry to its discussion', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText('Loading the library…')).toHaveCount(0, { timeout: 15000 })

    const card = page.locator('.submission-card').filter({ hasText: entry })
    await card.getByRole('link', { name: /^Discuss \(\d+\)$/ }).click()

    await expect(page).toHaveURL(/\/submission\/[0-9a-f-]+$/)
    await expect(page.getByRole('heading', { name: /^Discussion/ })).toBeVisible()
    // Signed out, the thread reads but offers nothing to post with.
    await expect(page.getByText('Sign in to join the discussion.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Post' })).toHaveCount(0)
  })
})
