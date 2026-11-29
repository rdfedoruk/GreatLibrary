import { expect, test } from '@playwright/test'
import { admin, cleanUp, creditProfile, seedProfile, seedSubmission } from './helpers'

// Leaderboards: who is credited on the most entries, people and entities
// listed apart. Anyone can see them, signed in or not.

/** One more than the most entries any profile of this type is credited on. */
async function topCount(type: 'person' | 'entity'): Promise<number> {
  const { data, error } = await admin
    .from('profiles')
    .select('submission_attributions ( count )')
    .eq('type', type)
  if (error) throw error
  const counts = (data as { submission_attributions: { count: number }[] }[]).map(
    (r) => r.submission_attributions[0]?.count ?? 0,
  )
  return Math.max(0, ...counts) + 1
}

test.describe('leaderboards', () => {
  test.afterAll(cleanUp)

  test('the most-credited person and entity top their own lists', async ({ page }) => {
    const stamp = crypto.randomUUID().slice(0, 8)
    const person = `Leading Person ${stamp}`
    const entity = `Leading Entity ${stamp}`
    const personId = await seedProfile(person)
    const entityId = await seedProfile(entity)
    await admin.from('profiles').update({ type: 'entity' }).eq('id', entityId)

    const personCount = await topCount('person')
    const entityCount = await topCount('entity')
    for (let i = 0; i < Math.max(personCount, entityCount); i++) {
      const id = await seedSubmission(personId, `Leaderboard entry ${stamp} ${i}`)
      if (i < personCount) await creditProfile(id, personId)
      if (i < entityCount) await creditProfile(id, entityId)
    }

    await page.goto('/')
    await page.getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Leaderboards' }).click()
    await expect(page).toHaveURL(/\/leaderboards$/)

    const people = page.getByRole('region', { name: 'Top Contributing People' })
    const entities = page.getByRole('region', { name: 'Top Contributing Entities' })

    const firstPerson = people.getByRole('listitem').first()
    await expect(firstPerson).toContainText(person)
    await expect(firstPerson).toContainText(`${personCount} entries`)
    await expect(entities.getByRole('listitem').first()).toContainText(entity)
    await expect(entities).not.toContainText(person)
    await expect(people).not.toContainText(entity)

    await firstPerson.getByRole('link', { name: person }).click()
    await expect(page).toHaveURL(/\/profile\//)
  })
})
