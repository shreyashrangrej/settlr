import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { useQuery } from 'convex/react'
import { useState } from 'react'
import { View } from 'react-native'

import { Chip, ChipRow, Segmented } from '@/components/controls'
import { ExportSheet } from '@/components/export-sheet'
import { MonthNav } from '@/components/month-nav'
import { GroupTile } from '@/components/tiles'
import { localIsoDate, monthName } from '@/lib/format'

/** Profile's "Export CSV": a month of everything, or one group in full. */
export function ExportPicker({ open, onClose }: { open: boolean; onClose: () => void }) {
  const today = localIsoDate()
  const groups = useQuery(api.groups.list, open ? {} : 'skip')
  const [what, setWhat] = useState<'month' | 'group'>('month')
  const [month, setMonth] = useState(today.slice(0, 7))
  const [groupId, setGroupId] = useState<Id<'groups'> | null>(null)
  const group = groups?.find((g) => g.id === groupId) ?? groups?.[0]
  const byGroup = what === 'group' && group
  return (
    <ExportSheet
      open={open}
      onClose={onClose}
      name={byGroup ? group.name : `Settlr ${month}`}
      from={byGroup ? undefined : `${month}-01`}
      to={byGroup ? '2100-12-31' : lastDay(month)}
      groupId={byGroup ? group.id : undefined}
      what={byGroup ? `Every expense and payment in ${group.name}` : `Your expenses and payments in ${monthName(month, today)}`}
    >
      <View style={{ paddingHorizontal: 16, paddingTop: 16, gap: 14 }}>
        <Segmented
          label="What to export"
          value={what}
          onChange={setWhat}
          options={[
            { value: 'month', label: 'A month' },
            { value: 'group', label: 'A group' },
          ]}
        />
        {what === 'month' ? (
          <MonthNav month={month} today={today} onChange={setMonth} />
        ) : (
          <ChipRow style={{ marginHorizontal: -16 }}>
            {(groups ?? []).map((g) => (
              <Chip
                key={g.id}
                tone={g.id === group?.id ? 'on' : 'neutral'}
                selected={g.id === group?.id}
                leading={<GroupTile id={g.id} name={g.name} size={22} radius={7} />}
                onPress={() => setGroupId(g.id)}
              >
                {g.name}
              </Chip>
            ))}
          </ChipRow>
        )}
      </View>
    </ExportSheet>
  )
}

function lastDay(month: string) {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`
}
