import { afterAll, describe, expect, it } from 'vitest'
import { admin, anonClient, castMember, deleteTestUsers, seedEntity, seedSubmission } from './helpers'

// Rules under test, from migration 21: the submission_bounties view says,
// per entry, which bounties are still open, and anyone can read it.

describe('submission bounties', () => {
  const stamp = crypto.randomUUID().slice(0, 8)
  const tagIds: string[] = []

  afterAll(async () => {
    await admin.from('tags').delete().in('id', tagIds)
    await deleteTestUsers()
  })

  const tag = async (type: string, status: string) => {
    const { data, error } = await admin
      .from('tags')
      .insert({ name: `Bounty ${type} ${status} ${stamp}`, type, status })
      .select('id')
      .single()
    if (error) throw error
    tagIds.push(data.id)
    return data.id as string
  }

  const bountiesOf = async (id: string) => {
    const { data, error } = await anonClient()
      .from('submission_bounties')
      .select('no_approved_tag, no_tag, no_approved_version, no_version, no_credit')
      .eq('id', id)
      .single()
    if (error) throw error
    return data
  }

  it('lists a bare entry under every bounty, readable signed out', async () => {
    const id = await seedSubmission(castMember('alice').profileId)
    expect(await bountiesOf(id)).toEqual({
      no_approved_tag: true,
      no_tag: true,
      no_approved_version: true,
      no_version: true,
      no_credit: true,
    })
  })

  it('tells suggested tags from approved ones, and ignores medium', async () => {
    const id = await seedSubmission(castMember('alice').profileId)
    const suggestedTopic = await tag('general', 'suggested')
    const approvedVersion = await tag('version', 'approved')
    const medium = await tag('medium', 'approved')
    const { error } = await admin.from('submission_tags').insert(
      [suggestedTopic, approvedVersion, medium].map((tag_id) => ({
        submission_id: id,
        tag_id,
      })),
    )
    if (error) throw error

    expect(await bountiesOf(id)).toMatchObject({
      no_approved_tag: true,
      no_tag: false,
      no_approved_version: false,
      no_version: false,
    })
  })

  it('closes the credit bounty once anyone is credited', async () => {
    const id = await seedSubmission(castMember('alice').profileId)
    const profileId = await seedEntity(`Bounty Maker ${stamp}`)
    const { error } = await admin
      .from('submission_attributions')
      .insert({ submission_id: id, profile_id: profileId })
    if (error) throw error

    expect((await bountiesOf(id)).no_credit).toBe(false)
  })
})
