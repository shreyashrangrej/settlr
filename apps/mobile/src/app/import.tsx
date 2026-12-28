import { api } from '@settlr/backend/convex/_generated/api'
import { groupNameOf, parseSplitwise, type SplitwiseImport } from '@settlr/shared/splitwise'
import { plural } from '@settlr/shared/format'
import { useMutation } from 'convex/react'
import * as DocumentPicker from 'expo-document-picker'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button } from '@/components/button'
import { Chip, ChipRow, Field } from '@/components/controls'
import { Icons } from '@/components/icons'
import { Screen, TopBar } from '@/components/screen'
import { Card, Rise, Row, Rows } from '@/components/surfaces'
import { Sub, Text, Title } from '@/components/text'
import { Tile } from '@/components/tiles'
import { useRun } from '@/lib/actions'
import { money } from '@/lib/format'
import { useColors } from '@/theme'

/** Import from Splitwise: pick the export, say which one is you, and it's a group here. */
export default function ImportScreen() {
  const colors = useColors()
  const router = useRouter()
  const save = useMutation(api.imports.splitwise)
  const { pending, run } = useRun()
  const [file, setFile] = useState<{ name: string; group: SplitwiseImport } | null>(null)
  const [name, setName] = useState('')
  const [me, setMe] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const group = file?.group
  const rows = group ? group.expenses.length + group.payments.length : 0

  async function pick() {
    // Phones label CSVs in many ways, so any file can be picked: reading it
    // tells whether it's one.
    const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true })
    if (result.canceled) return
    const picked = result.assets[0]!
    setError(null)
    setFile(null)
    setMe(null)
    try {
      const parsed = parseSplitwise(await (await fetch(picked.uri)).text())
      setFile({ name: picked.name, group: parsed })
      setName(groupNameOf(picked.name))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t read that file.')
    }
  }

  async function add() {
    if (!group || me === null) return
    const groupId = await run(
      () => save({ name, currency: group.currency, members: group.members, me, expenses: group.expenses, payments: group.payments }),
      'Group imported',
    )
    if (groupId) router.replace(`/groups/${groupId}`)
  }

  return (
    <Screen
      footer={
        group ? (
          <Button wide icon={Icons.fileUp} loading={pending} disabled={!name.trim() || me === null || rows === 0} onPress={add}>
            {me === null ? 'Pick which one is you' : `Import ${plural(rows, 'row')}`}
          </Button>
        ) : (
          <Button wide icon={Icons.fileUp} onPress={pick}>
            Choose the file
          </Button>
        )
      }
    >
      <TopBar />
      <View style={styles.head}>
        <Title>Import from Splitwise</Title>
        <Sub size={14} lineHeight={20} style={{ marginTop: 6 }}>
          In Splitwise, open the group’s settings and export it as a spreadsheet, then pick the file here.
        </Sub>
      </View>
      {error ? (
        <View style={[styles.note, { backgroundColor: colors.oweSoft }]}>
          <Icons.alert color={colors.owe} size={18} />
          <Text weight={600} size={13.5} lineHeight={20} color="owe" style={styles.flex} accessibilityRole="alert">
            {error}
          </Text>
        </View>
      ) : null}
      {file && group ? (
        <Rise index={1}>
          <Card style={styles.file}>
            <Tile hue="green" icon={Icons.fileUp} />
            <View style={styles.flex}>
              <Text weight={700} size={15} numberOfLines={1}>
                {file.name}
              </Text>
              <Sub>{`${plural(rows, 'row')} · ${plural(group.members.length, 'person', 'people')} · ${group.currency}`}</Sub>
            </View>
            <Button size="sm" variant="neutral" onPress={pick}>
              Change
            </Button>
          </Card>
          <View style={styles.field}>
            <Field label="Group name" value={name} onChangeText={setName} maxLength={60} />
          </View>
          <Text weight={700} size={13} color="muted" style={styles.label}>
            Which one is you?
          </Text>
          <ChipRow>
            {group.members.map((m, i) => (
              <Chip key={i} tone={me === i ? 'on' : 'neutral'} icon={me === i ? Icons.check : undefined} selected={me === i} onPress={() => setMe(i)}>
                {m}
              </Chip>
            ))}
          </ChipRow>
          <Card style={styles.gap}>
            <Rows>
              <Row
                minHeight={58}
                leading={<Tile hue="violet" size={38} radius={13} icon={Icons.receipt} iconSize={18} />}
                title={plural(group.expenses.length, 'expense')}
                subtitle={`${money(group.expenses.reduce((sum, e) => sum + e.amountCents, 0), group.currency)}, with their exact shares`}
              />
              <Row
                minHeight={58}
                leading={<Tile hue="green" size={38} radius={13} icon={Icons.swap} iconSize={18} />}
                title={plural(group.payments.length, 'payment')}
                subtitle="So the balances match"
              />
            </Rows>
          </Card>
          {group.skipped.length > 0 ? (
            <View style={[styles.note, { backgroundColor: colors.warnSoft }]}>
              <Icons.alert color={colors.warn} size={18} />
              <View style={styles.flex}>
                <Text weight={800} size={13.5} color="warn">
                  {`${plural(group.skipped.length, 'row')} can’t come over`}
                </Text>
                {group.skipped.slice(0, 5).map((line) => (
                  <Text key={line} weight={600} size={13} lineHeight={19} color="warn">
                    {line}
                  </Text>
                ))}
                {group.skipped.length > 5 ? (
                  <Text weight={600} size={13} color="warn">
                    {`and ${group.skipped.length - 5} more`}
                  </Text>
                ) : null}
              </View>
            </View>
          ) : null}
        </Rise>
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  head: { paddingHorizontal: 20 },
  file: { marginTop: 16, marginHorizontal: 16, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  field: { paddingHorizontal: 16, paddingTop: 18 },
  label: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 10 },
  gap: { marginTop: 18, marginHorizontal: 16 },
  note: { marginTop: 14, marginHorizontal: 16, padding: 14, borderRadius: 20, flexDirection: 'row', gap: 10 },
})
