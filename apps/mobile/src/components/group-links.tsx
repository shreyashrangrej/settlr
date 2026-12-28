import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { useMutation } from 'convex/react'
import * as Clipboard from 'expo-clipboard'
import { Share, StyleSheet, View } from 'react-native'

import { Button, IconButton } from '@/components/button'
import { Switch } from '@/components/controls'
import { Icons, type IconComponent } from '@/components/icons'
import { Sheet, SheetTitle, toast } from '@/components/overlay'
import { Sub, Text } from '@/components/text'
import { Tile } from '@/components/tiles'
import { useRun } from '@/lib/actions'
import { SITE_URL } from '@/lib/auth-client'
import { useColors, type Hue } from '@/theme'

type Group = { id: Id<'groups'>; name: string; inviteToken: string | null; shareToken: string | null }

/** The group's two links: one to join it, one only to look. The owner's to turn on, renew and off. */
export function GroupLinksSheet({ open, onClose, group }: { open: boolean; onClose: () => void; group: Group }) {
  return (
    <Sheet open={open} onClose={onClose} label="Invite and share">
      <SheetTitle kicker={group.name}>Invite and share</SheetTitle>
      <View style={styles.body}>
        <LinkCard
          group={group}
          kind="invite"
          icon={Icons.userPlus}
          hue="violet"
          title="Join link"
          hint="Anyone with it can join the group"
          url={group.inviteToken && `${SITE_URL}/join/${group.inviteToken}`}
          message={(url) => `Join “${group.name}” on Settlr: ${url}`}
        />
        <LinkCard
          group={group}
          kind="share"
          icon={Icons.eye}
          hue="teal"
          title="Read-only link"
          hint="Look, but not change anything"
          url={group.shareToken && `${SITE_URL}/share/${group.shareToken}`}
          message={(url) => `“${group.name}” on Settlr: ${url}`}
        />
        <Sub align="center">A new link stops the old one working.</Sub>
      </View>
    </Sheet>
  )
}

function LinkCard({
  group,
  kind,
  icon,
  hue,
  title,
  hint,
  url,
  message,
}: {
  group: Group
  kind: 'invite' | 'share'
  icon: IconComponent
  hue: Hue
  title: string
  hint: string
  url: string | null
  message: (url: string) => string
}) {
  const colors = useColors()
  const setLink = useMutation(api.groups.setLink)
  const { pending, run } = useRun()
  const set = (enabled: boolean, done?: string) => run(() => setLink({ groupId: group.id, link: kind, enabled }), done)
  return (
    <View style={[styles.card, url ? { backgroundColor: colors.surface2, borderColor: colors.surface2 } : { borderColor: colors.surface3 }]}>
      <View style={styles.row}>
        <Tile hue={hue} size={40} radius={13} icon={icon} iconSize={18} />
        <View style={styles.flex}>
          <Text weight={700} size={15.5}>
            {title}
          </Text>
          <Sub>{hint}</Sub>
        </View>
        <Switch label={title} value={url !== null} onChange={(on) => !pending && set(on)} />
      </View>
      {url ? (
        <>
          <View style={[styles.link, { backgroundColor: colors.surface }]}>
            <Icons.link color={colors.faint} size={17} />
            <Text weight={700} size={14} numberOfLines={1} style={styles.flex} selectable>
              {url.replace(/^https?:\/\//, '')}
            </Text>
            <IconButton
              icon={Icons.copy}
              label={`Copy the ${title.toLowerCase()}`}
              size={40}
              iconSize={18}
              onPress={async () => {
                await Clipboard.setStringAsync(url)
                toast('Link copied')
              }}
            />
          </View>
          <View style={styles.row}>
            <Button size="md" icon={Icons.share} style={styles.flex} onPress={() => void Share.share({ message: message(url) }).catch(() => undefined)}>
              Share link
            </Button>
            <Button
              size="md"
              icon={Icons.undo}
              style={styles.flex}
              colors={{ bg: colors.surface, fg: colors.text }}
              loading={pending}
              accessibilityLabel={`New ${title.toLowerCase()}`}
              onPress={() => set(true, 'New link made')}
            >
              New link
            </Button>
          </View>
        </>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  body: { paddingHorizontal: 16, paddingTop: 16, gap: 12 },
  card: { borderRadius: 24, borderWidth: 1.5, padding: 15, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  link: { height: 48, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 14, paddingRight: 4 },
})
