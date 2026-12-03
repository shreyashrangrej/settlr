import { api } from '@settlr/backend/convex/_generated/api'
import { shiftMonth } from '@settlr/shared/format'
import { FAMILY_RELATION_LABELS } from '@settlr/shared/schemas'
import { useQuery } from 'convex/react'
import { useRouter } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { IconButton } from '@/components/button'
import { Icons } from '@/components/icons'
import { Screen, TopBar } from '@/components/screen'
import { Card, Empty, Rise, Row, RowEnd, Rows, Section, SkeletonRows } from '@/components/surfaces'
import { Label, Sub, Text } from '@/components/text'
import { Avatar, Badge } from '@/components/tiles'
import { SITE_URL } from '@/lib/auth-client'
import { topMember, totalsText } from '@/lib/family'
import { localIsoDate, monthName } from '@/lib/format'
import { cardShadow, useColors, useIsDark } from '@/theme'

/**
 * Family (Settlr Pro): the people you pay for and what each cost you in a
 * month. Their expenses are personal expenses tagged with their name.
 */
export default function FamilyScreen() {
  const colors = useColors()
  const isDark = useIsDark()
  const router = useRouter()
  const today = localIsoDate()
  const thisMonth = today.slice(0, 7)
  const [month, setMonth] = useState(thisMonth)
  const data = useQuery(api.family.overview, { month })
  const plan = useQuery(api.billing.status)
  const free = plan?.pro === false
  const top = data ? topMember(data.members, data.totals) : null

  return (
    <Screen>
      <TopBar
        title="Family"
        backLabel="Back"
        actions={free ? null : <IconButton icon={Icons.plus} tone="filled" label="Add family member" onPress={() => router.push('/family/new')} />}
      />
      <Rise index={1} style={styles.controls}>
        <View style={[styles.monthNav, { backgroundColor: colors.surface }, cardShadow(isDark)]}>
          <IconButton icon={Icons.chevL} label="Previous month" size={38} iconSize={18} onPress={() => setMonth((m) => shiftMonth(m, -1))} />
          <Text weight={800} size={15} numberOfLines={1} style={{ paddingHorizontal: 2 }}>
            {monthName(month, today)}
          </Text>
          <IconButton
            icon={Icons.chevR}
            label="Next month"
            size={38}
            iconSize={18}
            onPress={() => setMonth((m) => shiftMonth(m, 1))}
            disabled={month >= thisMonth}
          />
        </View>
      </Rise>

      <Rise index={2}>
        <Card style={styles.total}>
          <Label>Spent on family</Label>
          <Text display weight={800} size={34} lineHeight={40} tracking={-0.035} tabular adjustsFontSizeToFit numberOfLines={1}>
            {data ? totalsText(data.totals) || '—' : ' '}
          </Text>
          <Sub>
            {data
              ? top
                ? `Most on ${top.member.name} · ${data.count === 1 ? '1 expense' : `${data.count} expenses`}`
                : 'Nothing spent on family this month'
              : ' '}
          </Sub>
          <Sub style={{ marginTop: 8 }}>Not split: it’s your money, so it counts in your spending and budget too.</Sub>
        </Card>
      </Rise>

      <Section title="Family members" right={data && data.members.length > 0 ? <Label>{data.members.length}</Label> : undefined} />
      <Rise index={3} style={styles.gutter}>
        {data === undefined ? (
          <SkeletonRows count={3} />
        ) : data.members.length === 0 ? (
          <Card>
            {free ? (
              <Empty
                icon={Icons.family}
                title="Family members come with Settlr Pro"
                hint="Add the people you pay for, like your parents or your children, and see what each of them costs you."
                action="Get Settlr Pro"
                onAction={() => WebBrowser.openBrowserAsync(`${SITE_URL}/pro`)}
              />
            ) : (
              <Empty
                icon={Icons.family}
                title="No family members yet"
                hint="Add the people you pay for, then tag expenses with who they were for."
                action="Add family member"
                onAction={() => router.push('/family/new')}
              />
            )}
          </Card>
        ) : (
          <Card>
            <Rows inset={62}>
              {data.members.map((m) => (
                <Row
                  key={m.id}
                  minHeight={64}
                  leading={<Avatar id={m.id} name={m.name} />}
                  title={m.name}
                  subtitle={`${FAMILY_RELATION_LABELS[m.relation]} · ${m.count === 1 ? '1 expense' : `${m.count} expenses`}`}
                  end={
                    m.totals.length > 0 ? (
                      <RowEnd amount={totalsText(m.totals)} />
                    ) : (
                      <Text weight={700} size={13} color="faint">
                        Nothing yet
                      </Text>
                    )
                  }
                  onPress={() => router.push({ pathname: '/family/[memberId]', params: { memberId: m.id, month } })}
                  accessibilityLabel={m.name}
                />
              ))}
            </Rows>
          </Card>
        )}
      </Rise>
      {free && data && data.members.length > 0 ? (
        <View style={[styles.gutter, { marginTop: 12, alignItems: 'center' }]}>
          <Badge size="md" icon={Icons.family}>
            Adding family members is part of Settlr Pro
          </Badge>
        </View>
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  gutter: { marginHorizontal: 16 },
  controls: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 4 },
  monthNav: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 46, paddingHorizontal: 4, borderRadius: 999 },
  total: { marginTop: 14, marginHorizontal: 16, padding: 18, gap: 2 },
})
