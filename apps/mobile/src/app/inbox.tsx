import { api } from '@settlr/backend/convex/_generated/api'
import { useMutation, useQuery } from 'convex/react'
import * as Clipboard from 'expo-clipboard'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button, IconButton } from '@/components/button'
import { DraftSheet, type InboxItem } from '@/components/draft-sheet'
import { Icons } from '@/components/icons'
import { confirm, toast } from '@/components/overlay'
import { usePlan } from '@/components/pro'
import { ProPage } from '@/components/pro-page'
import { Screen, TopBar } from '@/components/screen'
import { Card, Empty, Rise, Section, SkeletonRows } from '@/components/surfaces'
import { Label, Sub, Text, Title } from '@/components/text'
import { Badge, CategoryTile, Tile } from '@/components/tiles'
import { useRun } from '@/lib/actions'
import { categoryLook } from '@/lib/category'
import { localIsoDate, money, shortDate, timeAgo } from '@/lib/format'
import { usePrefs } from '@/lib/prefs'
import { useColors } from '@/theme'

/** Receipts and bills you forwarded by email, each a draft to add. Settlr Pro. */
export default function InboxScreen() {
  const colors = useColors()
  const { pro } = usePlan()
  const items = useQuery(api.inbox.list)
  const profile = useQuery(api.profiles.me)
  const reset = useMutation(api.profiles.resetInbox)
  const { pending, run } = useRun()
  const [editing, setEditing] = useState<InboxItem | null>(null)
  const [open, setOpen] = useState(false)
  const address = profile?.inboxAddress

  // Drafts that came in while you had Pro can still be handled.
  if (pro === false && items?.length === 0) {
    return <ProPage icon={Icons.mail} title="A receipt inbox, with Pro" body="Get an address to forward receipts and bills to. Each one is read and waits here as a draft to add." />
  }

  async function renew() {
    const ok = await confirm({
      title: 'Make a new address?',
      body: 'The old one stops working straight away.',
      confirm: 'Make a new one',
      icon: Icons.mail,
    })
    if (ok) await run(() => reset({}), 'New address made')
  }

  return (
    <Screen>
      <TopBar
        backLabel="Back to spending"
        actions={address ? <IconButton icon={Icons.repeat} label="Make a new address" onPress={renew} /> : undefined}
      />
      <View style={styles.head}>
        <Title>Receipt inbox</Title>
        <Sub size={14} lineHeight={20} style={{ marginTop: 6 }}>
          Forward a receipt or bill to your address. It becomes a draft here.
        </Sub>
      </View>
      {profile ? (
        <Rise index={1}>
          <Card style={styles.address}>
            <Tile hue="violet" size={40} radius={13} icon={Icons.mail} iconSize={18} />
            <View style={styles.grow}>
              {address ? (
                <>
                  <Label>Your address · keep it private</Label>
                  <Text weight={700} size={14.5} selectable>
                    {address}
                  </Text>
                </>
              ) : (
                <Sub>{profile.inboxAvailable ? 'You don’t have an address yet.' : 'Email forwarding isn’t set up on this Settlr server yet.'}</Sub>
              )}
            </View>
            {address ? (
              <IconButton
                icon={Icons.copy}
                tone="neutral"
                size={40}
                iconSize={18}
                label="Copy address"
                onPress={async () => {
                  await Clipboard.setStringAsync(address)
                  toast('Address copied')
                }}
              />
            ) : profile.inboxAvailable ? (
              <Button size="sm" loading={pending} onPress={() => run(() => reset({}), 'Address made')}>
                Make one
              </Button>
            ) : null}
          </Card>
        </Rise>
      ) : null}

      <Section title="To check" right={items?.length ? <Badge tone="accent">{`${items.length} new`}</Badge> : undefined} />
      {items === undefined ? (
        <View style={{ marginHorizontal: 16 }}>
          <SkeletonRows />
        </View>
      ) : items.length === 0 ? (
        <Empty icon={Icons.mail} title="Nothing waiting" hint="Forwarded emails show up here as drafts." />
      ) : (
        items.map((item, i) => (
          <Rise key={item.id} index={2 + i}>
            <DraftCard
              item={item}
              onEdit={() => {
                setEditing(item)
                setOpen(true)
              }}
            />
          </Rise>
        ))
      )}
      <Sub align="center" style={[styles.foot, { color: colors.muted }]}>
        Added ones go to your personal spending.
      </Sub>
      <DraftSheet open={open} onClose={() => setOpen(false)} item={editing} />
    </Screen>
  )
}

function DraftCard({ item, onEdit }: { item: InboxItem; onEdit: () => void }) {
  const colors = useColors()
  const prefs = usePrefs()
  const today = localIsoDate()
  const accept = useMutation(api.inbox.accept)
  const dismiss = useMutation(api.inbox.dismiss)
  const { pending, run } = useRun()
  const { draft } = item
  const amount = draft?.amountCents
  const category = { category: draft?.category ?? ('other' as const), customCategory: null }
  const name = draft?.description || item.subject || 'this email'
  return (
    <Card style={styles.card}>
      <View style={styles.line}>
        <View style={styles.grow}>
          <Text weight={700} size={15.5} numberOfLines={1}>
            {item.subject || '(no subject)'}
          </Text>
          <Sub numberOfLines={1}>{`From ${item.from || 'unknown'}`}</Sub>
        </View>
        <Label>{timeAgo(item.receivedAt)}</Label>
      </View>
      <View style={[styles.draft, { backgroundColor: colors.surface2 }]}>
        {draft ? (
          <>
            <CategoryTile {...category} size={40} />
            <View style={styles.grow}>
              <Text weight={700} size={15} numberOfLines={1}>
                {draft.description}
              </Text>
              <Sub>{`${categoryLook(category).name} · ${shortDate(draft.date ?? today, today)}`}</Sub>
            </View>
            <Text weight={800} size={17} tabular>
              {amount ? money(amount, draft.currency ?? prefs.currency) : 'No amount'}
            </Text>
          </>
        ) : (
          <Sub>Reading it…</Sub>
        )}
      </View>
      <View style={styles.buttons}>
        <Button
          size="sm"
          icon={Icons.plus}
          style={styles.grow}
          loading={pending}
          accessibilityLabel={`Add ${name}`}
          onPress={() => {
            // Without an amount there's something to fill in first.
            if (!draft || !amount || !draft.description.trim()) return onEdit()
            void run(
              () =>
                accept({
                  itemId: item.id,
                  description: draft.description,
                  amountCents: amount,
                  currency: draft.currency ?? prefs.currency,
                  category: category.category,
                  date: draft.date ?? today,
                }),
              `Added ${draft.description}`,
            )
          }}
        >
          Add
        </Button>
        <Button size="sm" variant="neutral" accessibilityLabel={`Edit ${name}`} onPress={onEdit}>
          Edit
        </Button>
        <Button size="sm" variant="neutral" accessibilityLabel={`Dismiss ${name}`} onPress={() => run(() => dismiss({ itemId: item.id }), 'Dismissed')}>
          Dismiss
        </Button>
      </View>
    </Card>
  )
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  head: { paddingHorizontal: 20 },
  address: { marginTop: 16, marginHorizontal: 16, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  card: { marginHorizontal: 16, marginBottom: 12, padding: 16 },
  line: { flexDirection: 'row', gap: 10 },
  draft: { marginTop: 12, padding: 12, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 12 },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 12 },
  foot: { paddingTop: 4, paddingHorizontal: 30 },
})
