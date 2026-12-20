import { expect, test } from '@playwright/test'
import { admin, cleanUp, creditProfile, seedProfile, seedSubmission } from './helpers'

// Leaderboards: who is credited on the most entries, people and entities
// listed apart. Anyone can see them, signed in or not.

/** One more than the most entries any profile of this type is credited on, and at least two. */
async function topCount(type: 'person' | 'entity'): Promise<number> {
  const { data, error } = await admin
    .from('profiles')
    .select('submission_attributions ( count )')
    .eq('type', type)
  if (error) throw error
  const counts = (data as { submission_attributions: { count: number }[] }[]).map(
    (r) => r.submission_attributions[0]?.count ?? 0,
  )
  return Math.max(1, ...counts) + 1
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

  test('the busiest topic tag tops Top 25 Tags and opens the feed', async ({ page }) => {
    const stamp = crypto.randomUUID().slice(0, 8)
    const name = `Busiest Tag ${stamp}`
    const { data: tag, error } = await admin
      .from('tags')
      .insert({ name, type: 'general', status: 'approved' })
      .select('id')
      .single()
    if (error) throw error

    // Twenty-four more topic tags, on one entry each, so the list is full
    // whatever else is in the test project.
    const owner = await seedProfile(`Tag Leader ${stamp}`)
    const { data: others, error: othersError } = await admin
      .from('tags')
      .insert(
        Array.from({ length: 24 }, (_, i) => ({
          name: `Quieter Tag ${i} ${stamp}`,
          type: 'general',
          status: 'approved',
        })),
      )
      .select('id')
    if (othersError) throw othersError
    const quiet = await seedSubmission(owner, `Quieter entry ${stamp}`)
    const { error: linkError } = await admin
      .from('submission_tags')
      .insert(others.map((t) => ({ submission_id: quiet, tag_id: t.id })))
    if (linkError) throw linkError

    // One more use than the busiest topic tag already has.
    const { data: uses } = await admin
      .from('tags')
      .select('submission_tags ( count )')
      .eq('type', 'general')
    const count =
      Math.max(
        0,
        ...(uses as { submission_tags: { count: number }[] }[]).map(
          (r) => r.submission_tags[0]?.count ?? 0,
        ),
      ) + 1
    for (let i = 0; i < count; i++) {
      const id = await seedSubmission(owner, `Tag leaderboard entry ${stamp} ${i}`)
      await admin.from('submission_tags').insert({ submission_id: id, tag_id: tag.id })
    }

    try {
      await page.goto('/leaderboards')
      const list = page.getByRole('region', { name: 'Top 25 Tags' })
      const first = list.getByRole('listitem').first()
      await expect(first).toContainText(name)
      await expect(first).toContainText(`${count} entries`)
      // Medium tags stay off it, however many entries carry them.
      await expect(list.getByRole('link', { name: 'Video', exact: true })).toHaveCount(0)
      await expect(list.getByRole('listitem')).toHaveCount(25)
      // Ties still get their own number: 1 to 25, no repeats.
      await expect(list.locator('.leaderboard-rank')).toHaveText(
        Array.from({ length: 25 }, (_, i) => String(i + 1)),
      )

      await first.getByRole('link', { name }).click()
      await expect(page).toHaveURL(/\/\?tag=busiest-tag-/)
    } finally {
      await admin.from('tags').delete().in('id', [tag.id, ...others.map((t) => t.id)])
    }
  })
})
