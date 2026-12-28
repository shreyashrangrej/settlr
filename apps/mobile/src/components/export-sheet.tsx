import { api } from '@settlr/backend/convex/_generated/api'
import type { Id } from '@settlr/backend/convex/_generated/dataModel'
import { exportCsv, exportFileName } from '@settlr/shared/export'
import { useConvex } from 'convex/react'
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button } from '@/components/button'
import { Icons } from '@/components/icons'
import { Sheet, SheetTitle, toast } from '@/components/overlay'
import { Sub } from '@/components/text'
import { useRun } from '@/lib/actions'
import { saveText, shareText } from '@/lib/files'

/** "Export CSV": every expense and payment between two dates, saved on the phone or shared. */
export function ExportSheet({
  open,
  onClose,
  name,
  from = '2000-01-01',
  to,
  groupId,
  what,
  children,
}: {
  open: boolean
  onClose: () => void
  /** The file's name, and the sheet's kicker. */
  name: string
  from?: string
  to: string
  groupId?: Id<'groups'>
  /** "Every expense and payment in this group". */
  what: string
  /** Choices above the buttons. */
  children?: ReactNode
}) {
  const convex = useConvex()
  const { pending, run } = useRun()

  async function make(send: (csv: string, file: string) => Promise<boolean | void>, done?: string) {
    await run(async () => {
      const { rows, truncated } = await convex.query(api.exports.range, { from, to, ...(groupId ? { groupId } : {}) })
      if ((await send(exportCsv(rows), exportFileName(name))) === false) return
      onClose()
      if (truncated) toast('Only the first 5,000 rows were exported.', { tone: 'bad' })
      else if (done) toast(done)
    })
  }

  return (
    <Sheet open={open} onClose={onClose} label="Export CSV">
      <SheetTitle kicker={name}>Export CSV</SheetTitle>
      <Sub size={14} lineHeight={20} style={styles.text}>
        {`${what}, for Excel or Google Sheets.`}
      </Sub>
      {children}
      <View style={styles.actions}>
        <Button wide icon={Icons.download} loading={pending} onPress={() => make((csv, file) => saveText(csv, file, 'text/csv'), 'Saved to your phone')}>
          Save to phone
        </Button>
        <Button wide variant="neutral" icon={Icons.share} disabled={pending} onPress={() => make((csv, file) => shareText(csv, file, 'text/csv'))}>
          Share
        </Button>
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  text: { paddingHorizontal: 20, paddingTop: 8 },
  actions: { paddingHorizontal: 16, paddingTop: 18, gap: 10 },
})
