import { internal } from './_generated/api'
import { internalMutation } from './_generated/server'
import { DAY } from './usage'

// Records that are only useful for a while, cleared by a daily cron:
// notifications after 90 days, forwarded emails once handled (after 30
// days; unhandled ones after 90), rate-limit rows whose window ended and
// handled payment webhook ids after 30 days.

const NOTIFICATIONS_KEEP = 90 * DAY
const INBOX_HANDLED_KEEP = 30 * DAY
const INBOX_KEEP = 90 * DAY
// The longest window in usage.ts is a month (free AI uses).
const USAGE_KEEP = 31 * DAY
const WEBHOOKS_KEEP = 30 * DAY
const BATCH = 300

export const purge = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now()
    let more = false

    const notifications = await ctx.db
      .query('notifications')
      .withIndex('by_creation_time', (q) => q.lt('_creationTime', now - NOTIFICATIONS_KEEP))
      .take(BATCH)
    for (const row of notifications) await ctx.db.delete('notifications', row._id)
    more ||= notifications.length === BATCH

    const inbox = await ctx.db
      .query('inboxItems')
      .withIndex('by_creation_time', (q) => q.lt('_creationTime', now - INBOX_HANDLED_KEEP))
      .take(BATCH)
    for (const row of inbox) {
      if (row.status !== 'new' || row._creationTime < now - INBOX_KEEP) {
        await ctx.db.delete('inboxItems', row._id)
      }
    }
    // Unhandled items younger than INBOX_KEEP stay, so a full batch of them
    // isn't a reason to go again.
    more ||= inbox.length === BATCH && inbox.some((row) => row.status !== 'new')

    const usage = await ctx.db
      .query('usage')
      .withIndex('by_windowStart', (q) => q.lt('windowStart', now - USAGE_KEEP))
      .take(BATCH)
    for (const row of usage) await ctx.db.delete('usage', row._id)
    more ||= usage.length === BATCH

    const webhooks = await ctx.db
      .query('webhookEvents')
      .withIndex('by_creation_time', (q) => q.lt('_creationTime', now - WEBHOOKS_KEEP))
      .take(BATCH)
    for (const row of webhooks) await ctx.db.delete('webhookEvents', row._id)
    more ||= webhooks.length === BATCH

    if (more) await ctx.scheduler.runAfter(0, internal.retention.purge, {})
    return null
  },
})
