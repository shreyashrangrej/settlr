import type { SavedFile } from './last-seen'

// The web build (the browser tests) has no files; saved-file.ts is the app's.
const KEY = 'settlr_last_seen'

export const savedFile: SavedFile = {
  read: () => localStorage.getItem(KEY),
  write: (text) => localStorage.setItem(KEY, text),
  clear: () => localStorage.removeItem(KEY),
}
