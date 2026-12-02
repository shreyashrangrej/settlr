import type { Metadata } from 'next'

import { Prefetched } from '#/components/prefetched'
import { prefetchQuery } from '#/server/convex.server'
import { api } from '@settlr/backend/convex/_generated/api'
import { EditGroupView } from './view'

export const metadata: Metadata = { title: 'Edit group · Settlr' }

// SSR: full. The form starts from the group the layout already loaded; your
// connected friends, and which member each one is, are prefetched for
// linking members to their accounts.
export default async function EditGroupPage({
  params,
}: {
  params: Promise<{ groupId: string }>
}) {
  const { groupId } = await params
  const [friends, memberFriends] = await Promise.all([
    prefetchQuery(api.friends.list, {}),
    prefetchQuery(api.groups.memberFriends, { groupId }),
  ])
  return (
    <Prefetched queries={[friends.entry, memberFriends.entry]}>
      <EditGroupView />
    </Prefetched>
  )
}
