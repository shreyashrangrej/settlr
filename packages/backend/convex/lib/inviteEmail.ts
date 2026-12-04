import { internal } from '../_generated/api'
import type { MutationCtx } from '../_generated/server'
import { DAY, INVITE_EMAILS_PER_DAY_TOTAL, withinLimit } from '../usage'

/**
 * Emails someone about a friend request or group invite waiting for them.
 * Past the daily cap across all accounts it sends nothing: the request
 * still waits in the app.
 */
export async function emailInvite(
  ctx: MutationCtx,
  email: { to: string; fromName: string; fromEmail: string; groupName?: string },
) {
  if (!(await withinLimit(ctx, 'invite-email:all', INVITE_EMAILS_PER_DAY_TOTAL, DAY))) return
  const { groupName, ...rest } = email
  if (groupName === undefined) {
    await ctx.scheduler.runAfter(0, internal.notifyEmail.friendRequest, rest)
  } else {
    await ctx.scheduler.runAfter(0, internal.notifyEmail.groupInvite, { ...rest, groupName })
  }
}
