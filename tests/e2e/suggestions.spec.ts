import { expect, test } from '@playwright/test'
import { admin, cleanUp, signIn, signInFresh, signOut } from './helpers'

// Signed-in accounts add suggestions; everyone sees the list. Only an account
// holding manage_suggestions sees the state picker and Delete.
test.describe('suggestions', () => {
  // The second journey works on the suggestion the first one makes.
  test.describe.configure({ mode: 'serial' })
  const idea = `Journey suggestion ${crypto.randomUUID()}`

  const savedVotes = async () => {
    const { data } = await admin
      .from('suggestions')
      .select('suggestion_votes ( value )')
      .eq('body', idea)
      .single()
    return data?.suggestion_votes
  }

  test.afterAll(async () => {
    await admin.from('suggestions').delete().eq('body', idea)
    await cleanUp()
  })

  test('a signed-in account suggests, and a visitor can read it but not suggest', async ({
    page,
  }) => {
    await signIn(page)
    await page.goto('/')
    await page.getByRole('link', { name: 'Suggestions' }).click()
    await page.getByRole('textbox', { name: 'Your suggestion' }).fill(idea)
    await page.getByRole('button', { name: 'Suggest' }).click()

    const row = page.getByRole('row', { name: new RegExp(idea) })
    await expect(row).toContainText('Considering')
    await expect(page.getByRole('textbox', { name: 'Your suggestion' })).toHaveValue('')
    await expect(row.getByRole('combobox')).toHaveCount(0)
    await expect(row.getByRole('button', { name: /Delete/ })).toHaveCount(0)

    // Voting: up, then clicking up again takes it back.
    await row.getByRole('button', { name: 'Upvote' }).click()
    await expect(row.getByTitle('Net votes')).toHaveText('1')
    await expect.poll(savedVotes).toEqual([{ value: 1 }])
    await row.getByRole('button', { name: 'Downvote' }).click()
    await expect(row.getByTitle('Net votes')).toHaveText('-1')
    await row.getByRole('button', { name: 'Downvote' }).click()
    await expect(row.getByTitle('Net votes')).toHaveText('0')
    await row.getByRole('button', { name: 'Upvote' }).click()
    await expect(row.getByTitle('Net votes')).toHaveText('1')
    await expect.poll(savedVotes).toEqual([{ value: 1 }])

    await signOut(page)
    await page.goto('/suggestions')
    const seen = page.getByRole('row', { name: new RegExp(idea) })
    await expect(seen).toContainText('1 vote')
    await expect(seen.getByRole('button', { name: 'Upvote' })).toHaveCount(0)
    await expect(page.getByText('Sign in to make a suggestion.')).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Your suggestion' })).toHaveCount(0)
  })

  test('an account with the capability changes the state and deletes', async ({ page }) => {
    const manager = await signInFresh(page, 'Suggestion Manager')
    await admin
      .from('capability_grants')
      .insert({ user_id: manager.userId, capability: 'manage_suggestions' })
    await page.goto('/suggestions')

    const row = page.getByRole('row', { name: new RegExp(idea) })
    await row.getByRole('combobox').selectOption('Implemented')
    await expect
      .poll(async () => (await admin.from('suggestions').select('state').eq('body', idea)).data)
      .toEqual([{ state: 'implemented' }])

    page.once('dialog', (dialog) => dialog.accept())
    await row.getByRole('button', { name: /Delete/ }).click()
    await expect(row).toHaveCount(0)
    const left = await admin.from('suggestions').select('id').eq('body', idea)
    expect(left.data ?? []).toHaveLength(0)
  })
})
