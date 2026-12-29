'use client'

import { SelectField } from '#/components/form-fields'
import type { Frequency } from '@settlr/shared/schemas'

export type Repeat = 'never' | Frequency

/** "Repeats": weekly, monthly or yearly, for something that does repeat. */
export function RepeatSelect({
  id,
  value,
  onChange,
}: {
  id: string
  value: Frequency
  onChange: (value: Frequency) => void
}) {
  return (
    <SelectField
      id={id}
      value={value}
      onChange={onChange}
      options={[
        { value: 'weekly', label: 'Every week' },
        { value: 'monthly', label: 'Every month' },
        { value: 'yearly', label: 'Every year' },
      ]}
    />
  )
}

export const REPEAT_HINT =
  'Settlr adds it on each due date (from the date above). Manage repeats on the Recurring page.'
