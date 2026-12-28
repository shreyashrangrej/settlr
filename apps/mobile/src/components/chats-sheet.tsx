import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { useMutation, useQuery } from 'convex/react'
import { ScrollView, StyleSheet, View } from 'react-native'

import { Button, IconButton } from '@/components/button'
import { Icons } from '@/components/icons'
import { Sheet, SheetTitle } from '@/components/overlay'
import { Empty, Row, SkeletonRows } from '@/components/surfaces'
import { Label } from '@/components/text'
import { Tile } from '@/components/tiles'
import { useRun } from '@/lib/actions'
import { chatSections } from '@/lib/assistant'
import { timeAgo } from '@/lib/format'
import { useColors } from '@/theme'

/** Your saved chats with the assistant, the same ones as on the website. */
export function ChatsSheet({
  open,
  onClose,
  current,
  onOpen,
  onNew,
  onDeleted,
}: {
  open: boolean
  onClose: () => void
  current: Id<'assistantChats'> | null
  onOpen: (chatId: Id<'assistantChats'>) => void
  onNew: () => void
  onDeleted: (chatId: Id<'assistantChats'>) => void
}) {
  const colors = useColors()
  const chats = useQuery(api.chats.list, open ? {} : 'skip')
  const remove = useMutation(api.chats.remove)
  const { run } = useRun()
  return (
    <Sheet open={open} onClose={onClose} label="Your chats">
      <SheetTitle>Your chats</SheetTitle>
      <View style={{ paddingHorizontal: 16, paddingTop: 14 }}>
        <Button wide variant="tonal" icon={Icons.plus} onPress={onNew}>
          New chat
        </Button>
      </View>
      <ScrollView style={{ flexShrink: 1 }}>
        {chats === undefined ? (
          <View style={{ padding: 16 }}>
            <SkeletonRows />
          </View>
        ) : chats.length === 0 ? (
          <Empty icon={Icons.msg} title="No saved chats" hint="What you ask here and on the website is kept in this list." />
        ) : (
          chatSections(chats, new Date()).map((section) => (
            <View key={section.title}>
              <Label style={styles.heading}>{section.title}</Label>
              {section.chats.map((chat) => (
                <Row
                  key={chat.id}
                  minHeight={60}
                  style={chat.id === current ? [styles.current, { backgroundColor: colors.accentSoft }] : undefined}
                  leading={<Tile hue={chat.id === current ? 'violet' : 'gray'} size={38} radius={13} icon={Icons.msg} iconSize={18} />}
                  title={chat.title}
                  titleSize={15}
                  subtitle={timeAgo(chat.updatedAt)}
                  accessibilityLabel={`Open chat: ${chat.title}`}
                  onPress={() => onOpen(chat.id)}
                  end={
                    <IconButton
                      icon={Icons.trash}
                      size={40}
                      iconSize={17}
                      color={colors.faint}
                      label={`Delete chat: ${chat.title}`}
                      onPress={async () => {
                        const done = await run(() => remove({ chatId: chat.id }), 'Chat deleted')
                        if (done !== undefined) onDeleted(chat.id)
                      }}
                    />
                  }
                />
              ))}
            </View>
          ))
        )}
      </ScrollView>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  heading: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 4 },
  current: { borderRadius: 18, marginHorizontal: 8, paddingHorizontal: 8 },
})
