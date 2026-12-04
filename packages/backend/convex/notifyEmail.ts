import { v } from 'convex/values'

import { formatMoney } from '@settlr/shared/format'
import { env, internalAction } from './_generated/server'
import { sendEmail } from './email'
import { currency } from './lib/validators'

// Emails other than sign-in codes: reminders to friends who aren't on
// Settlr, friend requests and group invites (the digest is in digest.ts).
// Without RESEND_API_KEY they're logged.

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

// Friend requests and group invites wait in the app for whoever signs in
// with the address; this email is how they find out. The sender's address
// is verified (a sign-in code or Google), so it's shown to say who it's from.
function inviteEmail(args: { to: string; subject: string; line: string; lineHtml: string }) {
  const url = `${env.SITE_URL}/notifications`
  return {
    to: args.to,
    subject: args.subject,
    text: `Hi,\n\n${args.line}\n\nSign in to Settlr with this email address (${args.to}) to accept: ${url}\n\nIf you don't know them, you can ignore this email.`,
    html: `<p>Hi,</p><p>${args.lineHtml}</p><p><a href="${escape(url)}">Sign in to Settlr</a> with this email address (${escape(args.to)}) to accept.</p><p style="color:#6b6b66">If you don't know them, you can ignore this email.</p>`,
  }
}

export const friendRequest = internalAction({
  args: { to: v.string(), fromName: v.string(), fromEmail: v.string() },
  handler: async (_ctx, args) => {
    const fromName = plainName(args.fromName, 'Someone')
    await sendEmail(
      inviteEmail({
        to: args.to,
        subject: 'You have a friend request on Settlr',
        line: `${fromName} (${args.fromEmail}) wants to split expenses with you on Settlr.`,
        lineHtml: `<strong>${escape(fromName)}</strong> (${escape(args.fromEmail)}) wants to split expenses with you on Settlr.`,
      }),
    )
    return null
  },
})

export const groupInvite = internalAction({
  args: { to: v.string(), fromName: v.string(), fromEmail: v.string(), groupName: v.string() },
  handler: async (_ctx, args) => {
    const fromName = plainName(args.fromName, 'Someone')
    const groupName = plainName(args.groupName, 'a group')
    await sendEmail(
      inviteEmail({
        to: args.to,
        subject: 'You’ve been added to a group on Settlr',
        line: `${fromName} (${args.fromEmail}) added you to the group “${groupName}” on Settlr.`,
        lineHtml: `<strong>${escape(fromName)}</strong> (${escape(args.fromEmail)}) added you to the group <strong>${escape(groupName)}</strong> on Settlr.`,
      }),
    )
    return null
  },
})
