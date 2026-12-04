import { describe, expect, test } from 'vitest'

import { api } from './_generated/api'
import { emailKey } from './lib/emailKey'
import { as, setup, today, type Backend } from './test.setup'

// Friend requests and group invites reach people by email address: the
// address someone typed has to find whoever signs in with it, and that
// person is emailed about it.

/** Someone signed in with a given address (e.g. through Google). */
function withEmail(t: Backend, name: string, email: string) {
  const id = name.toLowerCase()
  return t.withIdentity({ tokenIdentifier: `test|${id}`, subject: id, name, email })
}

async function scheduledEmails(t: Backend) {
  const jobs = await t.run((ctx) => ctx.db.system.query('_scheduled_functions').collect())
  return jobs
    .filter((job) => job.name.startsWith('notifyEmail:'))
    .map((job) => ({ name: job.name, to: (job.args[0] as { to: string }).to }))
}

describe('emailKey', () => {
  test('Gmail ignores dots, +tags and googlemail.com; other providers only case', () => {
    expect(emailKey(' Vaishnavi.B2202+trip@GoogleMail.com ')).toBe('vaishnavib2202@gmail.com')
    expect(emailKey('vaishnavib2202@gmail.com')).toBe('vaishnavib2202@gmail.com')
    expect(emailKey('Jo.Doe+x@Example.com')).toBe('jo.doe+x@example.com')
  })
})

describe('friend requests by email', () => {
  test('a request is emailed to the address it was sent to', async () => {
    const t = setup()
    await as(t, 'Alice').mutation(api.friends.create, { name: 'Bob', email: 'Bob@Example.com' })
    expect(await scheduledEmails(t)).toEqual([
      { name: 'notifyEmail:friendRequest', to: 'bob@example.com' },
    ])
    // Re-sending while it's still pending doesn't email again.
    const [friend] = await as(t, 'Alice').query(api.friends.list, {})
    await as(t, 'Alice').mutation(api.friends.requestLink, { friendId: friend.id })
    expect(await scheduledEmails(t)).toHaveLength(1)
  })

  test('a Gmail address typed with dots or a +tag finds the plain address, even after signing up later', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const aliceSideId = await alice.mutation(api.friends.create, {
      name: 'Vai',
      email: 'Vaishnavi.B2202+settlr@gmail.com',
    })
    // Vai signs up afterwards with Google, which reports the plain address.
    const vai = withEmail(t, 'Vai', 'vaishnavib2202@gmail.com')
    expect(await vai.query(api.notifications.unreadCount, {})).toBe(1)
    const { requests } = await vai.query(api.notifications.list, {})
    expect(requests).toMatchObject([{ fromName: 'Alice', fromEmail: 'alice@example.com' }])
    await vai.mutation(api.notifications.acceptRequest, { requestId: requests[0].id })
    expect((await alice.query(api.friends.get, { friendId: aliceSideId }))!.status).toBe('linked')
  })

  test('requests stored before addresses were keyed still arrive', async () => {
    const t = setup()
    const friendId = await as(t, 'Alice').mutation(api.friends.create, { name: 'Bob' })
    await t.run(async (ctx) => {
      await ctx.db.insert('friendRequests', {
        fromUserId: 'test|alice',
        fromName: 'Alice',
        fromEmail: 'alice@example.com',
        fromFriendId: friendId,
        toEmail: 'b.ob@gmail.com',
        status: 'pending',
      })
    })
    const bob = withEmail(t, 'Bob', 'b.ob@gmail.com')
    const { requests } = await bob.query(api.notifications.list, {})
    expect(requests).toHaveLength(1)
    await bob.mutation(api.notifications.acceptRequest, { requestId: requests[0].id })
  })

  test('your own address in another Gmail form is refused', async () => {
    const t = setup()
    const me = withEmail(t, 'Sam', 'samdoe@gmail.com')
    await expect(
      me.mutation(api.friends.create, { name: 'Me', email: 'sam.doe@googlemail.com' }),
    ).rejects.toThrow('your own email')
  })
})

describe('group members added by email', () => {
  async function groupWithInvite(t: Backend) {
    const alice = as(t, 'Alice')
    const groupId = await alice.mutation(api.groups.create, {
      name: 'Flat',
      currency: 'INR',
      members: ['Cara', 'Bob@Example.com'],
    })
    return { alice, groupId }
  }

  test('someone who isn’t a friend is invited, and becomes that member on accepting', async () => {
    const t = setup()
    const { alice, groupId } = await groupWithInvite(t)
    const group = (await alice.query(api.groups.get, { groupId }))!
    expect(group.members.map((m) => [m.name, m.linked, m.invited])).toEqual([
      ['Alice', true, false],
      ['Cara', false, false],
      ['bob@example.com', false, true],
    ])
    expect(await scheduledEmails(t)).toEqual([
      { name: 'notifyEmail:groupInvite', to: 'bob@example.com' },
    ])
    // History from before they join is theirs once they do.
    await alice.mutation(api.groups.addExpense, {
      groupId,
      description: 'Rent',
      amountCents: 90_000,
      paidBy: 'm1',
      splitAmong: ['m1', 'm2', 'm3'],
      category: 'lodging',
      date: today(),
    })

    const bob = as(t, 'Bob')
    expect(await bob.query(api.notifications.unreadCount, {})).toBe(1)
    const { groupInvites } = await bob.query(api.notifications.list, {})
    expect(groupInvites).toMatchObject([{ fromName: 'Alice', groupName: 'Flat' }])
    expect(await bob.query(api.groups.get, { groupId })).toBeNull()

    expect(await bob.mutation(api.groups.acceptInvite, { inviteId: groupInvites[0].id })).toBe(
      groupId,
    )
    const joined = (await bob.query(api.groups.get, { groupId }))!
    expect(joined.meMemberId).toBe('m3')
    // They take their own name in place of the address.
    expect(joined.members[2]).toMatchObject({ name: 'Bob', linked: true, invited: false, netCents: -30_000 })
    expect((await bob.query(api.groups.list, {})).map((g) => g.id)).toEqual([groupId])
    expect((await bob.query(api.notifications.list, {})).groupInvites).toEqual([])
    expect((await alice.query(api.notifications.list, {})).items[0]).toMatchObject({
      kind: 'group_joined',
      actorName: 'Bob',
    })
  })

  test('only the addressee can see or accept an invite', async () => {
    const t = setup()
    await groupWithInvite(t)
    const { groupInvites } = await as(t, 'Bob').query(api.notifications.list, {})
    const mallory = as(t, 'Mallory')
    expect((await mallory.query(api.notifications.list, {})).groupInvites).toEqual([])
    await expect(
      mallory.mutation(api.groups.acceptInvite, { inviteId: groupInvites[0].id }),
    ).rejects.toThrow('no longer available')
    await expect(
      mallory.mutation(api.groups.declineInvite, { inviteId: groupInvites[0].id }),
    ).rejects.toThrow('no longer available')
  })

  test('declining leaves the member in the group, unlinked', async () => {
    const t = setup()
    const { alice, groupId } = await groupWithInvite(t)
    const bob = as(t, 'Bob')
    const { groupInvites } = await bob.query(api.notifications.list, {})
    await bob.mutation(api.groups.declineInvite, { inviteId: groupInvites[0].id })
    expect((await bob.query(api.notifications.list, {})).groupInvites).toEqual([])
    expect((await alice.query(api.groups.get, { groupId }))!.members[2]).toMatchObject({
      name: 'bob@example.com',
      linked: false,
      invited: false,
    })
  })

  test('a connected friend’s address links them straight away', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const bob = as(t, 'Bob')
    await alice.mutation(api.friends.create, { name: 'Bobby', email: 'bob@example.com' })
    const { requests } = await bob.query(api.notifications.list, {})
    await bob.mutation(api.notifications.acceptRequest, { requestId: requests[0].id })

    const groupId = await alice.mutation(api.groups.create, {
      name: 'Flat',
      currency: 'INR',
      members: ['bob@example.com'],
    })
    expect((await alice.query(api.groups.get, { groupId }))!.members[1]).toMatchObject({
      name: 'Bobby',
      linked: true,
      invited: false,
    })
    expect((await bob.query(api.groups.list, {})).map((g) => g.id)).toEqual([groupId])
    expect((await bob.query(api.notifications.list, {})).items[0]).toMatchObject({
      kind: 'group_added',
      groupName: 'Flat',
    })
  })

  test('editing a group can invite by email, and removing the member withdraws it', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    const groupId = await alice.mutation(api.groups.create, {
      name: 'Flat',
      currency: 'INR',
      members: ['Cara'],
    })
    const bob = as(t, 'Bob')
    // Renaming Cara to an address invites that person as Cara's member.
    await alice.mutation(api.groups.update, {
      groupId,
      name: 'Flat',
      currency: 'INR',
      members: [
        { id: 'm1', name: 'Alice' },
        { id: 'm2', name: 'bob@example.com', friendId: null },
      ],
    })
    expect((await bob.query(api.notifications.list, {})).groupInvites).toHaveLength(1)
    // Saving again unchanged doesn't invite twice.
    await alice.mutation(api.groups.update, {
      groupId,
      name: 'Flat',
      currency: 'INR',
      members: [
        { id: 'm1', name: 'Alice' },
        { id: 'm2', name: 'bob@example.com', friendId: null },
        { name: 'Dev' },
      ],
    })
    expect(await scheduledEmails(t)).toHaveLength(1)

    const { members } = (await alice.query(api.groups.get, { groupId }))!
    await alice.mutation(api.groups.update, {
      groupId,
      name: 'Flat',
      currency: 'INR',
      members: members.filter((m) => m.id !== 'm2').map((m) => ({ id: m.id, name: m.name })),
    })
    expect((await bob.query(api.notifications.list, {})).groupInvites).toEqual([])
    expect(await bob.query(api.notifications.unreadCount, {})).toBe(0)
  })

  test('deleting the group withdraws its invites', async () => {
    const t = setup()
    const { alice, groupId } = await groupWithInvite(t)
    await alice.mutation(api.groups.remove, { groupId })
    expect((await as(t, 'Bob').query(api.notifications.list, {})).groupInvites).toEqual([])
    expect(await t.run((ctx) => ctx.db.query('groupInvites').collect())).toEqual([])
  })

  test('your own address, or the same address twice, is refused', async () => {
    const t = setup()
    const alice = as(t, 'Alice')
    await expect(
      alice.mutation(api.groups.create, {
        name: 'Flat',
        currency: 'INR',
        members: ['alice@example.com'],
      }),
    ).rejects.toThrow('your own email')
    await expect(
      alice.mutation(api.groups.create, {
        name: 'Flat',
        currency: 'INR',
        members: ['bob@example.com', 'Bob@example.com'],
      }),
    ).rejects.toThrow('unique')
  })
})
