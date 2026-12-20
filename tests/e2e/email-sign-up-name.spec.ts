import { expect, test } from '@playwright/test'
import { admin, cleanUp, signUpByEmailLink } from './helpers'

// Someone who signs up by emailed link has given no name. They are "Member"
// until they pick one, and their email never shows in a name or an address.
test.describe('signing up by email link', () => {
  test.afterAll(cleanUp)

  test('asks for a name, and never shows the email', async ({ page }) => {
    const { email, profileId } = await signUpByEmailLink(page)
    const [local] = email.split('@')
    const profile = async () =>
      (await admin.from('profiles').select('display_name, slug').eq('id', profileId).single()).data!
    const expectNoEmail = async () => {
      const { display_name, slug } = await profile()
      for (const shown of [display_name, slug]) {
        expect(shown).not.toContain(local)
        expect(shown).not.toContain('example')
      }
      await expect(page.locator('body')).not.toContainText(local)
    }

    await page.goto('/')
    const prompt = page.getByRole('region', { name: 'Choose your public name' })
    await expect(prompt).toBeVisible()
    await expect(page.getByTitle('Your profile')).toHaveText('Member')
    expect((await profile()).display_name).toBe('Member')
    await expectNoEmail()

    // An email address is refused as a name.
    await prompt.getByLabel('Your public name').fill(email)
    await prompt.getByRole('button', { name: 'Save' }).click()
    await expect(prompt.getByRole('alert')).toContainText('can’t contain an email address')

    const name = `Linked Person ${crypto.randomUUID().slice(0, 8)}`
    await prompt.getByLabel('Your public name').fill(name)
    await prompt.getByRole('button', { name: 'Save' }).click()
    await expect(prompt).toHaveCount(0)
    await expect(page.getByTitle('Your profile')).toHaveText(name)
    await expectNoEmail()

    // The name can be changed again from their own profile.
    await page.getByTitle('Your profile').click()
    await expect(page).toHaveURL(/\/profile\/linked-person-/)
    const better = `Renamed Person ${crypto.randomUUID().slice(0, 8)}`
    await page.getByRole('button', { name: 'Change name' }).click()
    await page.getByLabel('Your public name').fill(better)
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page).toHaveURL(/\/profile\/renamed-person-/)
    await expect(page.locator('.profile-name')).toContainText(better)
    await expect(page.getByTitle('Your profile')).toHaveText(better)
    await expectNoEmail()
  })

  test('nobody else’s name can be changed', async ({ page }) => {
    await signUpByEmailLink(page)
    const { data } = await admin
      .from('profiles')
      .insert({
        display_name: 'Somebody Else',
        status: 'approved',
        slug: `journey-${crypto.randomUUID()}`,
      })
      .select('id, slug')
      .single()
    try {
      await page.goto(`/profile/${data!.slug}`)
      await expect(page.locator('.profile-name')).toContainText('Somebody Else')
      await expect(page.getByTitle('Your profile')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Change name' })).toHaveCount(0)
    } finally {
      await admin.from('profiles').delete().eq('id', data!.id)
    }
  })
})
