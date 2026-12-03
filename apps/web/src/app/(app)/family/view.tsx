'use client'

import { convexQuery } from '@convex-dev/react-query'
import { useSuspenseQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { ChevronRight, Crown, HeartHandshake, Receipt, Users, Wallet } from 'lucide-react'

import { PageIcon } from '#/components/expense-page'
import { AddFamilyMember } from '#/components/family'
import { PersonAvatar } from '#/components/ledger'
import { MonthNav } from '#/components/month-nav'
import { PageHeader, SplitLayout } from '#/components/page-header'
import { ProBadge, UpgradeLink, usePlan } from '#/components/pro'
import { StatCard, StatGrid } from '#/components/stat-card'
import { Badge } from '#/components/ui/badge'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '#/components/ui/card'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '#/components/ui/empty'
import { formatMoney, formatMonth } from '@settlr/shared/format'
import { FAMILY_RELATION_LABELS } from '@settlr/shared/schemas'
import { api } from '@settlr/backend/convex/_generated/api'

const money = (totals: Array<{ currency: Parameters<typeof formatMoney>[1]; cents: number }>) =>
  totals.map((t) => formatMoney(t.cents, t.currency)).join(' + ')

/**
 * Family (Settlr Pro): the people you pay for, and what each cost you in
 * `month`. Their expenses are personal expenses tagged with their name.
 */
export function FamilyView({ month, thisMonth }: { month: string; thisMonth: string }) {
  const { data } = useSuspenseQuery(convexQuery(api.family.overview, { month }))
  const { pro } = usePlan()
  const main = data.totals[0]
  const top = main
    ? data.members
        .map((m) => ({ m, cents: m.totals.find((t) => t.currency === main.currency)?.cents ?? 0 }))
        .sort((a, b) => b.cents - a.cents)[0]
    : undefined

  return (
    <>
      <PageHeader
        media={
          <PageIcon>
            <HeartHandshake />
          </PageIcon>
        }
        title="Family"
        description="What you spend on the people you look after. Nothing is split: it’s your money, so it counts in Personal too."
        actions={
          <>
            <MonthNav to="/family" month={month} thisMonth={thisMonth} />
            <AddFamilyMember />
          </>
        }
      />

      <SplitLayout aside={<About />}>
        <StatGrid>
          <StatCard
            label="Spent on family"
            icon={<Wallet />}
            value={money(data.totals)}
          />
          <StatCard label="Family members" icon={<Users />} value={data.members.length || ''} />
          <StatCard label="Expenses" icon={<Receipt />} value={data.count || ''} />
          <StatCard
            label="Spent on most"
            icon={<Crown />}
            value={top && top.cents > 0 ? top.m.name : ''}
            hint={top && top.cents > 0 && main ? formatMoney(top.cents, main.currency) : undefined}
          />
        </StatGrid>

        {data.members.length === 0 ? (
          <Empty className="border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <HeartHandshake />
              </EmptyMedia>
              <EmptyTitle className="flex items-center gap-2">
                No family members yet {pro === false && <ProBadge />}
              </EmptyTitle>
              <EmptyDescription>
                Add the people you pay for, like your parents or your children, then tag expenses
                with who they were for to see what each of them costs you.
                {pro === false && ' Family members come with Settlr Pro.'}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              {pro === false ? <UpgradeLink>Get Settlr Pro</UpgradeLink> : <AddFamilyMember variant="outline" />}
            </EmptyContent>
          </Empty>
        ) : (
          <ul className="stagger grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-4">
            {data.members.map((member) => (
              <li key={member.id}>
                <Link
                  href={month === thisMonth ? `/family/${member.id}` : `/family/${member.id}?month=${month}`}
                  className="block h-full rounded-xl no-underline outline-none transition-[translate] duration-200 ease-out-quint hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <Card size="sm" className="h-full transition-[border-color] duration-200 hover:border-primary/50">
                    <CardHeader>
                      <div className="flex min-w-0 items-center gap-3">
                        <PersonAvatar name={member.name} size="lg" />
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <CardTitle className="truncate">{member.name}</CardTitle>
                          <CardDescription>{FAMILY_RELATION_LABELS[member.relation]}</CardDescription>
                        </div>
                      </div>
                      <CardAction>
                        <ChevronRight className="size-4 text-muted-foreground" />
                      </CardAction>
                    </CardHeader>
                    <CardContent className="mt-auto flex flex-wrap items-end justify-between gap-2 text-sm">
                      {member.totals.length > 0 ? (
                        <span className="grid gap-0.5">
                          <span className="text-xs text-muted-foreground">{formatMonth(month)}</span>
                          <span className="font-semibold tabular-nums">{money(member.totals)}</span>
                        </span>
                      ) : (
                        <span className="text-muted-foreground">Nothing in {formatMonth(month)}</span>
                      )}
                      {member.count > 0 && (
                        <Badge variant="secondary">
                          {member.count} {member.count === 1 ? 'expense' : 'expenses'}
                        </Badge>
                      )}
                    </CardContent>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </SplitLayout>
    </>
  )
}

function About() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HeartHandshake className="size-4 text-primary" aria-hidden="true" />
          How family works
        </CardTitle>
        <CardDescription>
          Add an expense from someone’s page, or pick who it was for with the{' '}
          <span className="font-medium text-foreground">For</span> chip when you add a personal
          expense. It stays yours: it counts in Personal and your budget, and no one owes anything.
          Removing someone keeps their expenses as your own.
        </CardDescription>
      </CardHeader>
    </Card>
  )
}
