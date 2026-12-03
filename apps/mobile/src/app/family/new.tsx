import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { FAMILY_RELATION_LABELS, FAMILY_RELATIONS, familyMemberForm, type FamilyRelation } from '@settlr/shared/schemas'
import { useMutation, useQuery } from 'convex/react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button } from '@/components/button'
import { Chip, ChipRow, Field } from '@/components/controls'
import { Icons } from '@/components/icons'
import { Sheet } from '@/components/overlay'
import { Label, Sub, Text } from '@/components/text'
import { Avatar } from '@/components/tiles'
import { useRun } from '@/lib/actions'

/**
 * Add a family member (Settlr Pro), or with `id` rename one: a sheet over
 * whatever opened it.
 */
export default function FamilyMemberSheet() {
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id?: string }>()
  const members = useQuery(api.family.list)
  const create = useMutation(api.family.create)
  const update = useMutation(api.family.update)
  const { pending, run } = useRun()
  const [open, setOpen] = useState(true)
  const [name, setName] = useState('')
  const [relation, setRelation] = useState<FamilyRelation>('parent')
  const [error, setError] = useState<string | undefined>()
  const existing = id ? members?.find((m) => m.id === id) : undefined

  // Editing: start from what they have, once it's loaded.
  const loaded = useRef(false)
  useEffect(() => {
    if (loaded.current || !existing) return
    loaded.current = true
    setName(existing.name)
    setRelation(existing.relation)
  }, [existing])

  const after = useRef<(() => void) | undefined>(undefined)
  function close(then?: () => void) {
    after.current = then
    setOpen(false)
  }
  function closed() {
    router.back()
    after.current?.()
  }

  async function submit() {
    const parsed = familyMemberForm.safeParse({ name, relation })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message)
      return
    }
    setError(undefined)
    if (existing) {
      const done = await run(() => update({ memberId: existing.id, ...parsed.data }), 'Saved')
      if (done !== undefined) close()
      return
    }
    const newId = await run(() => create(parsed.data), `Added ${parsed.data.name}`)
    if (newId) close(() => router.push(`/family/${newId as Id<'familyMembers'>}`))
  }

  const title = id ? 'Edit family member' : 'Add family member'
  return (
    <Sheet open={open} onClose={() => close()} onClosed={closed} label={title}>
      <View style={styles.head}>
        <Avatar id={existing?.id} name={name || '?'} size="xl" />
        <View style={styles.grow}>
          <Text accessibilityRole="header" display weight={700} size={26} lineHeight={32}>
            {title}
          </Text>
          <Sub>Someone you pay for. Nothing is split.</Sub>
        </View>
      </View>
      <View style={styles.form}>
        <Field
          label="Name"
          value={name}
          onChangeText={(t) => {
            setName(t)
            setError(undefined)
          }}
          placeholder="Mom"
          autoFocus={!id}
          autoCapitalize="words"
          error={error}
          onSubmitEditing={submit}
        />
      </View>
      <Label style={styles.label}>Who they are to you</Label>
      <ChipRow>
        {FAMILY_RELATIONS.map((r) => (
          <Chip key={r} tone={r === relation ? 'on' : 'neutral'} selected={r === relation} onPress={() => setRelation(r)}>
            {FAMILY_RELATION_LABELS[r]}
          </Chip>
        ))}
      </ChipRow>
      <View style={styles.actions}>
        <Button wide icon={id ? Icons.check : Icons.plus} onPress={submit} loading={pending} style={{ height: 56 }}>
          {id ? 'Save' : 'Add to family'}
        </Button>
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingTop: 10 },
  form: { paddingHorizontal: 20, paddingTop: 20 },
  label: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 8 },
  actions: { paddingHorizontal: 16, paddingTop: 20 },
})
