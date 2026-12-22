import { File, Paths } from 'expo-file-system'

import type { SavedFile } from './last-seen'

// Where the last known balances are kept (lib/last-seen.ts). In the app's
// cache folder: other apps can't read it, it isn't part of the phone's
// backups, and Android may clear it when it's short of space. Written
// synchronously (a few KB), so a write can't land after a delete.
// Web build: saved-file.web.ts.
const file = () => new File(Paths.cache, 'last-seen.json')

export const savedFile: SavedFile = {
  read() {
    try {
      const saved = file()
      return saved.exists ? saved.textSync() : null
    } catch {
      return null
    }
  },
  write(text) {
    try {
      file().writeSync(text)
    } catch {
      // No room: the next start waits for the server, as a first one does.
    }
  },
  clear() {
    try {
      const saved = file()
      if (saved.exists) saved.delete()
    } catch {
      // Nothing there to delete.
    }
  },
}
