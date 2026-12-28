import { api } from '@settlr/backend/convex/_generated/api'
import { useMutation, useQuery } from 'convex/react'
import * as Clipboard from 'expo-clipboard'
import { StyleSheet, View } from 'react-native'

import { Button, IconButton } from '@/components/button'
import { Note } from '@/components/expense-sheets'
import { Icons } from '@/components/icons'
import { confirm, toast } from '@/components/overlay'
import { Screen, TopBar } from '@/components/screen'
import { Card, Empty, Rise, Row, Rows, Section, SkeletonRows } from '@/components/surfaces'
import { Sub, Text, Title } from '@/components/text'
import { Tile } from '@/components/tiles'
import { useRun } from '@/lib/actions'
import { SITE_URL } from '@/lib/auth-client'
import { timeAgo } from '@/lib/format'
import { useColors } from '@/theme'

const CONNECTOR = `${SITE_URL}/api/mcp`

/** The AI apps that can use your Settlr (Claude, ChatGPT), and connecting one. */
export default function AppsScreen() {
  const colors = useColors()
  const apps = useQuery(api.mcp.connections)
  const disconnect = useMutation(api.mcp.disconnect)
  const { pending, run } = useRun()

  return (
    <Screen>
      <TopBar />
      <View style={{ paddingHorizontal: 20 }}>
        <Title>Connected apps</Title>
        <Sub size={14} lineHeight={20} style={{ marginTop: 6 }}>
          AI apps that can read and change your expenses.
        </Sub>
      </View>
      <Rise index={1} style={styles.gap}>
        {apps === undefined ? (
          <SkeletonRows count={2} />
        ) : (
          <Card>
            {apps.length === 0 ? (
              <Empty icon={Icons.plug} title="Nothing connected" hint="Connect Claude or ChatGPT with the address below." />
            ) : (
              <Rows>
                {apps.map((app) => (
                  <Row
                    key={app.clientId}
                    minHeight={70}
                    leading={<Tile hue="orange" icon={Icons.plug} />}
                    title={app.name}
                    subtitle={`Connected ${timeAgo(app.connectedAt)}`}
                    end={
                      <Button
                        size="sm"
                        variant="dangerTonal"
                        disabled={pending}
                        accessibilityLabel={`Disconnect ${app.name}`}
                        onPress={async () => {
                          const ok = await confirm({
                            title: `Disconnect ${app.name}?`,
                            body: 'It can’t use your Settlr any more. What it already added stays.',
                            confirm: 'Disconnect',
                            destructive: true,
                            icon: Icons.plug,
                          })
                          if (ok) await run(() => disconnect({ clientId: app.clientId }), `${app.name} disconnected`)
                        }}
                      >
                        Disconnect
                      </Button>
                    }
                  />
                ))}
              </Rows>
            )}
          </Card>
        )}
      </Rise>
      <Section title="Connect another" />
      <Rise index={2}>
        <Card style={styles.connect}>
          <Sub size={14} lineHeight={20}>
            Add this address as a connector in the AI app, then sign in to Settlr. It can add, find and edit expenses as you.
          </Sub>
          <View style={[styles.address, { backgroundColor: colors.surface2 }]}>
            <Text weight={700} size={14} numberOfLines={1} style={{ flex: 1 }} selectable>
              {CONNECTOR.replace(/^https?:\/\//, '')}
            </Text>
            <IconButton
              icon={Icons.copy}
              label="Copy connector URL"
              onPress={async () => {
                await Clipboard.setStringAsync(CONNECTOR)
                toast('Connector URL copied')
              }}
            />
          </View>
        </Card>
      </Rise>
      <View style={styles.gap}>
        <Note>Disconnecting stops an app straight away. What it already added stays.</Note>
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  gap: { marginTop: 16, marginHorizontal: 16 },
  connect: { marginHorizontal: 16, padding: 16 },
  address: { flexDirection: 'row', alignItems: 'center', height: 50, borderRadius: 16, marginTop: 12, paddingLeft: 16, paddingRight: 4 },
})
