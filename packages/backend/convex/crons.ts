import { cronJobs } from 'convex/server'

import { internal } from './_generated/api'

const crons = cronJobs()

// Recurring expenses due today (UTC), shortly after midnight.
crons.cron('add recurring expenses', '10 0 * * *', internal.recurring.processDue, {})

// Deleted expenses are kept for 30 days.
crons.cron('empty old trash', '30 1 * * *', internal.trash.purgeExpired, {})

// Uploaded files that never became a receipt.
crons.cron('sweep orphan uploads', '50 1 * * *', internal.receipts.sweepOrphanUploads, {})

// Old read notifications, handled inbox items and spent rate-limit windows.
crons.cron('purge old records', '10 2 * * *', internal.retention.purge, {})

// Trips that have ended: nudge whoever owes, archive the square ones.
crons.cron('end trips', '20 3 * * *', internal.trips.endTrips, {})

// The weekly digest email, Monday mornings (UTC).
crons.cron('weekly digest', '0 7 * * 1', internal.digest.sendAll, {})

export default crons
