import { v } from 'convex/values'

import { formatMoney } from '@settlr/shared/format'
import { internalAction } from './_generated/server'
import { sendEmail } from './email'
import { currency } from './lib/validators'

// Emails other than sign-in codes: reminders to friends who aren't on
// Settlr, and the weekly digest. Without RESEND_API_KEY they're logged.

function escape(text: string) {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

// Names are typed by whoever sends the reminder, so they're kept out of the
// subject and anything that looks like a link is dropped from them: the
// email shouldn't be usable to send someone else's message from our domain.
const LINKISH = /(?:[a-z][a-z0-9+.-]*:\/\/|www\.)\S*|\b[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?:\/\S*)?/gi

export function plainName(name: string, fallback: string) {
  const cleaned = name.replace(LINKISH, '').replace(/\s+/g, ' ').trim()
  return cleaned.length >= 1 ? cleaned.slice(0, 60) : fallback
}

export const reminder = internalAction({
  args: {
    to: v.string(),
    fromName: v.string(),
    friendName: v.string(),
    amounts: v.array(v.object({ currency, cents: v.number() })),
  },
  handler: async (_ctx, args) => {
    const owed = args.amounts.map((a) => formatMoney(a.cents, a.currency)).join(' + ')
    const fromName = plainName(args.fromName, 'A friend')
    const friendName = plainName(args.friendName, 'there')
    await sendEmail({
      to: args.to,
      subject: 'A payment reminder from Settlr',
      text: `Hi ${friendName},\n\nJust a friendly reminder from ${fromName}: you owe them ${owed} on Settlr.\n\nIf you've already paid, let them know so they can record it.`,
      html: `<p>Hi ${escape(friendName)},</p><p>Just a friendly reminder from <strong>${escape(fromName)}</strong>: you owe them <strong>${escape(owed)}</strong> on Settlr.</p><p>If you've already paid, let them know so they can record it.</p>`,
    })
    return null
  },
})
