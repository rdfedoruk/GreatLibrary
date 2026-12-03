import { afterAll, describe, expect, it } from 'vitest'
import { admin, anonClient, castMember, createTestUser, deleteTestUsers } from './helpers'

// Rules under test, from migration 22: anyone reads suggestions, signed-in
// accounts add them (recorded as theirs, starting as Considering), and only
// an account holding manage_suggestions changes a state or deletes one.

describe('suggestions', () => {
  afterAll(deleteTestUsers)

  const seed = async (profileId: string) => {
    const { data, error } = await admin
      .from('suggestions')
      .insert({ body: 'A fixture suggestion', suggested_by: profileId })
      .select('id')
      .single()
    if (error) throw error
    return data.id
  }
  const row = async (id: string) =>
    (await admin.from('suggestions').select('state, suggested_by').eq('id', id)).data?.[0]

  it('records who suggested it, starting as Considering', async () => {
    const alice = castMember('alice')
    const { data, error } = await alice.client
      .from('suggestions')
      .insert({ body: 'Dark mode please' })
      .select('id, state, suggested_by')
      .single()

    expect(error).toBeNull()
    expect(data).toMatchObject({ state: 'considering', suggested_by: alice.profileId })
    await admin.from('suggestions').delete().eq('id', data!.id)
  })

  it('refuses a suggestion made in someone else’s name, or already Implemented', async () => {
    const alice = castMember('alice')
    const bob = castMember('bob')

    const forged = await alice.client
      .from('suggestions')
      .insert({ body: 'Not mine', suggested_by: bob.profileId })
    expect(forged.error).not.toBeNull()

    const done = await alice.client
      .from('suggestions')
      .insert({ body: 'Already done', state: 'implemented' })
    expect(done.error).not.toBeNull()
  })

  it('refuses a blank suggestion', async () => {
    const { error } = await castMember('alice')
      .client.from('suggestions')
      .insert({ body: ' \n\t ' })
    expect(error).not.toBeNull()
  })

  it('refuses a signed-out visitor’s suggestion, but lets them read the list', async () => {
    const id = await seed(castMember('alice').profileId)
    const anon = anonClient()

    const { error } = await anon.from('suggestions').insert({ body: 'Anonymous idea' })
    expect(error).not.toBeNull()

    const read = await anon.from('suggestions').select('id').eq('id', id)
    expect(read.data).toHaveLength(1)
    await admin.from('suggestions').delete().eq('id', id)
  })

  it('lets an account holding the capability change a state and delete', async () => {
    const id = await seed(castMember('alice').profileId)
    const manager = await createTestUser('Suggestion Manager')
    await admin
      .from('capability_grants')
      .insert({ user_id: manager.userId, capability: 'manage_suggestions' })

    const update = await manager.client
      .from('suggestions')
      .update({ state: 'implemented' })
      .eq('id', id)
    expect(update.error).toBeNull()
    expect((await row(id))?.state).toBe('implemented')

    const del = await manager.client.from('suggestions').delete().eq('id', id)
    expect(del.error).toBeNull()
    expect(await row(id)).toBeUndefined()
  })

  it('refuses everyone else changing a state or deleting, even the suggester', async () => {
    const alice = castMember('alice')
    const id = await seed(alice.profileId)

    await alice.client.from('suggestions').update({ state: 'implemented' }).eq('id', id)
    await alice.client.from('suggestions').delete().eq('id', id)
    await anonClient().from('suggestions').delete().eq('id', id)

    expect((await row(id))?.state).toBe('considering')
    await admin.from('suggestions').delete().eq('id', id)
  })

  it('lets a signed-in account cast, change and retract its own vote, one per suggestion', async () => {
    const alice = castMember('alice')
    const id = await seed(castMember('bob').profileId)
    const votes = () => admin.from('suggestion_votes').select('user_id, value').eq('suggestion_id', id)

    const up = await alice.client.from('suggestion_votes').insert({ suggestion_id: id, value: 1 })
    expect(up.error).toBeNull()
    expect((await votes()).data).toEqual([{ user_id: alice.profileId, value: 1 }])

    const twice = await alice.client.from('suggestion_votes').insert({ suggestion_id: id, value: 1 })
    expect(twice.error).not.toBeNull()

    await alice.client.from('suggestion_votes').update({ value: -1 }).eq('suggestion_id', id)
    expect((await votes()).data).toEqual([{ user_id: alice.profileId, value: -1 }])

    await alice.client.from('suggestion_votes').delete().eq('suggestion_id', id)
    expect((await votes()).data).toEqual([])
    await admin.from('suggestions').delete().eq('id', id)
  })

  it('refuses votes by signed-out visitors, votes in someone else’s name, and touching others’ votes', async () => {
    const alice = castMember('alice')
    const bob = castMember('bob')
    const id = await seed(alice.profileId)
    await admin.from('suggestion_votes').insert({ suggestion_id: id, user_id: bob.profileId, value: 1 })

    const anon = await anonClient().from('suggestion_votes').insert({ suggestion_id: id, value: 1 })
    expect(anon.error).not.toBeNull()
    const forged = await alice.client
      .from('suggestion_votes')
      .insert({ suggestion_id: id, user_id: bob.profileId, value: -1 })
    expect(forged.error).not.toBeNull()

    await alice.client.from('suggestion_votes').update({ value: -1 }).eq('user_id', bob.profileId)
    await alice.client.from('suggestion_votes').delete().eq('user_id', bob.profileId)
    const left = await admin.from('suggestion_votes').select('value').eq('suggestion_id', id)
    expect(left.data).toEqual([{ value: 1 }])
    await admin.from('suggestions').delete().eq('id', id)
  })
})
