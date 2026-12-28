import { Directory, File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'

// Handing a file on: to another app through Android's share sheet, or into
// a folder on the phone the person picks. Web build: files.web.ts.

/** Fetches `url` into the app's cache and opens the share sheet with it. */
export async function shareDownload(url: string, name: string, mimeType: string) {
  const target = new File(Paths.cache, safe(name))
  if (target.exists) target.delete()
  const file = await File.downloadFileAsync(url, target)
  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: name })
}

/** Shares text as a file, e.g. a CSV. */
export async function shareText(text: string, name: string, mimeType: string) {
  const file = new File(Paths.cache, safe(name))
  file.writeSync(text)
  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: name })
}

/** Saves text into a folder picked on the phone. False when none was picked. */
export async function saveText(text: string, name: string, mimeType: string) {
  let folder: Directory
  try {
    folder = await Directory.pickDirectoryAsync()
  } catch {
    return false
  }
  folder.createFile(name, mimeType).writeSync(text)
  return true
}

const safe = (name: string) => name.replace(/[^\w .()-]/g, '_') || 'file'
