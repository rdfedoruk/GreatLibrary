import { afterAll, describe, expect, it } from 'vitest'
import { admin, anonClient, castMember,
  createTestUser, deleteTestUsers, seedEntity } from './helpers'

// Rules under test, from docs/current-state.md:
//   "Entities can never log in (linked_user_id must stay empty for them)."
//   "Only person-type pages can be claimed — enforced by a trigger."
//   "Only a verified identity locks a platform account."
//   Signup creates a profile automatically.

describe('profiles', () => {
  afterAll(deleteTestUsers)

  it('creates a profile automatically on signup', async () => {
    const member = await createTestUser('Auto Profiled')

    const { data, error } = await admin
      .from('profiles')
      .select('display_name, type, linked_user_id')
      .eq('id', member.profileId)
      .single()

    expect(error).toBeNull()
    expect(data?.display_name).toBe('Auto Profiled')
    expect(data?.type).toBe('person')
    expect(data?.linked_user_id).toBe(member.userId)
  })

  it('names an account with no name, or an email for a name, Member', async () => {
    for (const metadata of [{}, { full_name: '  ' }, { full_name: 'someone@example.com' }]) {
      const email = `nameless-${crypto.randomUUID()}@example.com`
      const { data: created, error } = await admin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: metadata,
      })
      if (error) throw error
      try {
        const { data } = await admin
          .from('profiles')
          .select('display_name, slug')
          .eq('id', created.user.id)
          .single()
        expect(data?.display_name).toBe('Member')
        expect(data?.slug).toMatch(/^member-[0-9a-f]{8}$/)
      } finally {
        await admin.from('profiles').delete().eq('id', created.user.id)
        await admin.auth.admin.deleteUser(created.user.id)
      }
    }
  })

  it('lets an account change its own name, moving its address, and nothing else', async () => {
    const member = await createTestUser('Before Renaming')
    const name = `After Renaming ${crypto.randomUUID().slice(0, 8)}`
    const row = async () =>
      (await admin.from('profiles').select('display_name, slug').eq('id', member.profileId).single())
        .data

    const renamed = await member.client.rpc('rename_own_profile', { p_display_name: ` ${name} ` })
    expect(renamed.error).toBeNull()
    expect(renamed.data).toMatch(/^after-renaming-/)
    expect(await row()).toEqual({ display_name: name, slug: renamed.data })

    // Only capitals changed: same address.
    const louder = await member.client.rpc('rename_own_profile', {
      p_display_name: name.toUpperCase(),
    })
    expect(louder.data).toBe(renamed.data)

    const direct = await member.client
      .from('profiles')
      .update({ slug: 'someone-example-com' })
      .eq('id', member.profileId)
    expect(direct.error).not.toBeNull()
    expect((await row())?.slug).toBe(renamed.data)
  })

  it('refuses a blank name, an email address as a name, or a visitor renaming', async () => {
    const member = castMember('alice')
    for (const name of ['  ', 'me@example.com', 'Me (me@example.com)']) {
      const { error } = await member.client.rpc('rename_own_profile', { p_display_name: name })
      expect(error?.code, name).toBe('23514')
    }
    const credited = await member.client.rpc('create_unclaimed_profile', {
      p_display_name: 'author@example.com',
    })
    expect(credited.error?.code).toBe('23514')

    const visitor = await anonClient().rpc('rename_own_profile', { p_display_name: 'Nobody' })
    expect(visitor.error).not.toBeNull()
  })

  it('refuses to give an entity a login', async () => {
    const member = castMember('alice')

    // Even with fixture privileges that bypass the permission rules, the
    // constraint holds — this one is not a permission, it is impossible.
    const { error } = await admin.from('profiles').insert({
      display_name: 'A Company',
      type: 'entity',
      slug: `entity-${crypto.randomUUID()}`,
      linked_user_id: member.userId,
    })

    expect(error).not.toBeNull()
    expect(error?.code).toBe('23514')
  })

  it('refuses a claim on an entity page', async () => {
    const member = castMember('alice')

    const entityId = await seedEntity('A Company That Cannot Be Claimed')

    const { error } = await member.client.from('claims').insert({
      profile_id: entityId,
      user_id: member.userId,
      status: 'pending',
    })

    expect(error).not.toBeNull()
  })

  it('lets a member add an unverified identity but never a verified one', async () => {
    const member = castMember('alice')

    const allowed = await member.client.from('profile_identities').insert({
      profile_id: member.profileId,
      platform: 'youtube',
      identity_value: `channel-${crypto.randomUUID()}`,
    })
    expect(allowed.error).toBeNull()

    const refused = await member.client.from('profile_identities').insert({
      profile_id: member.profileId,
      platform: 'youtube',
      identity_value: `channel-${crypto.randomUUID()}`,
      verified: true,
    })
    expect(refused.error).not.toBeNull()
  })

  it('lets two people claim the same unverified identity, but only one verified', async () => {
    const first = await createTestUser('First Claimant')
    const second = await createTestUser('Second Claimant')
    const channel = `contested-${crypto.randomUUID()}`

    // A squatter must not be able to permanently block the real owner.
    const a = await first.client
      .from('profile_identities')
      .insert({ profile_id: first.profileId, platform: 'youtube', identity_value: channel })
    const b = await second.client
      .from('profile_identities')
      .insert({ profile_id: second.profileId, platform: 'youtube', identity_value: channel })
    expect(a.error).toBeNull()
    expect(b.error).toBeNull()

    // Verifying both, however, is refused by the unique index.
    const firstVerified = await admin
      .from('profile_identities')
      .update({ verified: true })
      .eq('profile_id', first.profileId)
      .eq('identity_value', channel)
    expect(firstVerified.error).toBeNull()

    const secondVerified = await admin
      .from('profile_identities')
      .update({ verified: true })
      .eq('profile_id', second.profileId)
      .eq('identity_value', channel)
    expect(secondVerified.error?.code).toBe('23505')
  })

  it('refuses a signed-out visitor editing anyone‘s profile', async () => {
    const member = castMember('alice')
    const nameOf = async () =>
      (await admin.from('profiles').select('display_name').eq('id', member.profileId).single())
        .data?.display_name
    const before = await nameOf()

    const { data } = await anonClient()
      .from('profiles')
      .update({ display_name: 'Hacked' })
      .eq('id', member.profileId)
      .select()

    // No error, but no rows changed — the rule hides the row rather than
    // announcing it. Either way the name must be untouched.
    expect(data ?? []).toHaveLength(0)

    expect(await nameOf()).toBe(before)
  })
})
