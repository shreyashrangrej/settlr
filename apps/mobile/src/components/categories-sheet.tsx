import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import {
  CATEGORY_HUES,
  CATEGORY_ICONS,
  CATEGORY_NAME_MAX,
  customCategoryForm,
  type CategoryHue,
  type CategoryIcon,
  type CustomCategory,
} from '@settlr/shared/schemas'
import { useMutation, useQuery } from 'convex/react'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'

import { Button, IconButton } from '@/components/button'
import { Field } from '@/components/controls'
import { CUSTOM_CATEGORY_ICON, Icons } from '@/components/icons'
import { confirm, Sheet, SheetTitle } from '@/components/overlay'
import { pitchPro, UpgradeButton, usePlan } from '@/components/pro'
import { Empty, Row, Rows } from '@/components/surfaces'
import { Sub, Text } from '@/components/text'
import { CategoryTile, Tile } from '@/components/tiles'
import { errorText, useRun } from '@/lib/actions'
import { useColors } from '@/theme'

const isIcon = (icon: string): icon is CategoryIcon => (CATEGORY_ICONS as ReadonlyArray<string>).includes(icon)
const isHue = (hue: string): hue is CategoryHue => (CATEGORY_HUES as ReadonlyArray<string>).includes(hue)

/**
 * "Your categories": add (Settlr Pro), rename, recolour or delete the ones
 * you made. Changing and deleting stay free, so nobody is stuck with one.
 */
export function CategoriesSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const categories = useQuery(api.categories.list, open ? {} : 'skip')
  const remove = useMutation(api.categories.remove)
  const { run } = useRun()
  const { pro } = usePlan()
  // The one being edited, 'new' for a new one.
  const [editing, setEditing] = useState<CustomCategory | 'new' | null>(null)
  useEffect(() => {
    if (open) setEditing(null)
  }, [open])

  async function del(category: CustomCategory) {
    const ok = await confirm({
      title: `Delete ${category.name}?`,
      body: 'Its expenses move to Other, and any budget limit on it goes.',
      confirm: 'Delete',
      destructive: true,
    })
    if (ok) await run(() => remove({ categoryId: category.id as Id<'categories'> }), 'Category deleted')
  }

  return (
    <Sheet open={open} onClose={onClose} label="Your categories">
      <SheetTitle kicker="On top of the built-in ones">Your categories</SheetTitle>
      <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: 8 }}>
        {editing ? (
          <CategoryForm key={editing === 'new' ? 'new' : editing.id} category={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />
        ) : (
          <>
            {categories?.length === 0 ? <Empty icon={Icons.tag} title="None of your own yet" hint="Pets, coaching, a wedding: whatever the built-in ones don’t cover." /> : null}
            <Rows>
              {(categories ?? []).map((c) => (
                <Row
                  key={c.id}
                  minHeight={60}
                  leading={<CategoryTile category="other" customCategory={c} size={40} radius={13} />}
                  title={c.name}
                  end={
                    <View style={styles.row}>
                      <IconButton icon={Icons.pen} label={`Edit ${c.name}`} size={40} iconSize={18} onPress={() => setEditing(c)} />
                      <IconButton icon={Icons.trash} label={`Delete ${c.name}`} size={40} iconSize={18} onPress={() => del(c)} />
                    </View>
                  }
                />
              ))}
            </Rows>
            <View style={styles.actions}>
              <Button
                wide
                variant="tonal"
                icon={Icons.plus}
                onPress={() => {
                  if (pro === false) {
                    onClose()
                    pitchPro({ icon: Icons.tag, title: 'Your own categories with Pro', body: 'Name them, pick a colour and an icon, and give them their own budget limit.' })
                  } else setEditing('new')
                }}
              >
                New category
              </Button>
              <Sub align="center">Deleting one moves its expenses to Other.</Sub>
            </View>
          </>
        )}
      </ScrollView>
    </Sheet>
  )
}

function CategoryForm({ category, onDone }: { category: CustomCategory | null; onDone: () => void }) {
  const colors = useColors()
  const create = useMutation(api.categories.create)
  const update = useMutation(api.categories.update)
  const [name, setName] = useState(category?.name ?? '')
  const [icon, setIcon] = useState<CategoryIcon>(category && isIcon(category.icon) ? category.icon : 'tag')
  const [hue, setHue] = useState<CategoryHue>(category && isHue(category.hue) ? category.hue : 'green')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function save() {
    const checked = customCategoryForm.safeParse({ name, icon, hue })
    if (!checked.success) return setError(checked.error.issues[0]?.message ?? 'Check the name.')
    setError(null)
    setPending(true)
    try {
      if (category) await update({ categoryId: category.id as Id<'categories'>, ...checked.data })
      else await create(checked.data)
      onDone()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setPending(false)
    }
  }

  return (
    <View style={styles.form}>
      <View style={styles.nameRow}>
        <Tile hue={hue} size={56} radius={18} icon={CUSTOM_CATEGORY_ICON[icon]} />
        <Field label="Category name" value={name} onChangeText={setName} maxLength={CATEGORY_NAME_MAX} placeholder="e.g. Pets" returnKeyType="done" onSubmitEditing={save} style={{ flex: 1 }} />
      </View>
      <Text weight={700} size={13} color="muted">
        Colour
      </Text>
      <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Colour">
        {CATEGORY_HUES.map((h) => (
          <Pressable
            key={h}
            accessibilityRole="radio"
            accessibilityLabel={h}
            accessibilityState={{ checked: h === hue }}
            aria-checked={h === hue}
            onPress={() => setHue(h)}
            style={[styles.ring, { borderColor: h === hue ? colors.accent : 'transparent' }]}
          >
            <View style={[styles.dot, { backgroundColor: colors.hues[h].fg }]} />
          </Pressable>
        ))}
      </View>
      <Text weight={700} size={13} color="muted">
        Icon
      </Text>
      <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Icon">
        {CATEGORY_ICONS.map((key) => {
          const on = key === icon
          return (
            <Pressable
              key={key}
              accessibilityRole="radio"
              accessibilityLabel={key.replaceAll('-', ' ')}
              accessibilityState={{ checked: on }}
              aria-checked={on}
              onPress={() => setIcon(key)}
            >
              <Tile size={46} radius={15} hue={on ? hue : undefined} icon={CUSTOM_CATEGORY_ICON[key]} />
            </Pressable>
          )
        })}
      </View>
      {error ? (
        <>
          <Text weight={700} size={13.5} color="owe" accessibilityRole="alert">
            {error}
          </Text>
          <UpgradeButton message={error} />
        </>
      ) : null}
      <View style={styles.pair}>
        <Button variant="neutral" style={{ flex: 1 }} onPress={onDone}>
          Cancel
        </Button>
        <Button icon={Icons.check} style={{ flex: 1 }} onPress={save} loading={pending}>
          {category ? 'Save category' : 'Add category'}
        </Button>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  actions: { paddingHorizontal: 16, paddingTop: 12, gap: 10 },
  form: { paddingHorizontal: 16, paddingTop: 8, gap: 12 },
  nameRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  ring: { borderWidth: 3, borderRadius: 22, padding: 3 },
  dot: { width: 30, height: 30, borderRadius: 15 },
  pair: { flexDirection: 'row', gap: 10, paddingTop: 4 },
})
