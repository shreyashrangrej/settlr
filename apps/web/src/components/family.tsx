'use client'

import { useState } from 'react'
import { useConvexMutation } from '@convex-dev/react-query'
import { Pencil, UserPlus } from 'lucide-react'

import { FormDialog } from '#/components/form-dialog'
import { SelectField } from '#/components/form-fields'
import { useAction } from '#/components/ledger'
import { useAppRouter } from '#/components/navigation-progress'
import { ProBadge, usePlan } from '#/components/pro'
import { Button } from '#/components/ui/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '#/components/ui/field'
import { Input } from '#/components/ui/input'
import { Spinner } from '#/components/ui/spinner'
import {
  FAMILY_NAME_MAX,
  FAMILY_RELATIONS,
  FAMILY_RELATION_LABELS,
  familyMemberForm,
  type FamilyRelation,
} from '@settlr/shared/schemas'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { api } from '@settlr/backend/convex/_generated/api'

// Family members (Settlr Pro): adding and editing them. The pages are
// (app)/family; expenses pick one in the expense dialog's "For" chip.

export type FamilyMember = { id: string; name: string; relation: FamilyRelation }

const RELATIONS = FAMILY_RELATIONS.map((value) => ({ value, label: FAMILY_RELATION_LABELS[value] }))

/** Adds a family member, or edits `member`; `onDone` gets the id. */
function MemberForm({
  member,
  onDone,
}: {
  member?: FamilyMember
  onDone: (id: string) => void
}) {
  const create = useConvexMutation(api.family.create)
  const update = useConvexMutation(api.family.update)
  const [name, setName] = useState(member?.name ?? '')
  const [relation, setRelation] = useState<FamilyRelation>(member?.relation ?? 'parent')
  const { run, pending, error, setError } = useAction(
    async (values: { name: string; relation: FamilyRelation }) => {
      if (!member) return await create(values)
      await update({ memberId: member.id as Id<'familyMembers'>, ...values })
      return member.id
    },
    { success: member ? 'Saved' : 'Family member added' },
  )

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    const parsed = familyMemberForm.safeParse({ name, relation })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form')
      return
    }
    const done = await run(parsed.data)
    if (done) onDone(done.value)
  }

  return (
    <form noValidate onSubmit={onSubmit}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="family-name">Name</FieldLabel>
          <Input
            id="family-name"
            value={name}
            maxLength={FAMILY_NAME_MAX}
            placeholder="Mom"
            autoFocus
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="family-relation">Who they are to you</FieldLabel>
          <SelectField id="family-relation" value={relation} onChange={setRelation} options={RELATIONS} />
        </Field>
        {error && <FieldError>{error}</FieldError>}
        <Button type="submit" disabled={pending} className="justify-self-end">
          {pending && <Spinner />}
          {member ? 'Save' : 'Add family member'}
        </Button>
      </FieldGroup>
    </form>
  )
}

/** The header button that adds a family member, then opens their page. */
export function AddFamilyMember({ variant = 'default' }: { variant?: 'default' | 'outline' }) {
  const router = useAppRouter()
  const { pro } = usePlan()
  return (
    <FormDialog
      trigger={<Button variant={variant} />}
      label={
        <>
          <UserPlus />
          Add family member
          {pro === false && <ProBadge className="ml-0.5" />}
        </>
      }
      title="Add a family member"
      description="Someone you pay for, like a parent or a child. Their expenses are yours, tagged with their name; nothing is split and they don’t need an account."
    >
      {(close) => (
        <MemberForm
          onDone={(id) => {
            close()
            router.push(`/family/${id}`)
          }}
        />
      )}
    </FormDialog>
  )
}

/** The header button that renames a family member. */
export function EditFamilyMember({ member }: { member: FamilyMember }) {
  return (
    <FormDialog
      trigger={<Button variant="outline" />}
      label={
        <>
          <Pencil />
          Edit
        </>
      }
      title={`Edit ${member.name}`}
    >
      {(close) => <MemberForm member={member} onDone={close} />}
    </FormDialog>
  )
}
