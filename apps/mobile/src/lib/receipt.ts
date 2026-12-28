import { MAX_RECEIPT_BYTES, RECEIPT_TYPES } from '@settlr/shared/schemas'
import * as DocumentPicker from 'expo-document-picker'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import * as ImagePicker from 'expo-image-picker'

import { allowed, BIG_BYTES, Problem, smallerSize, type PickedFile } from './receipt-file'

// Picking a receipt on the phone: a photo from the camera or the gallery, or
// a file. Big camera photos are made smaller first (the web does the same),
// so they upload quickly and stay readable.

async function photo(asset: ImagePicker.ImagePickerAsset): Promise<PickedFile> {
  const type = asset.mimeType ?? 'image/jpeg'
  const name = asset.fileName ?? 'receipt.jpg'
  const size = smallerSize(asset.width, asset.height)
  // Phones can save photos in formats browsers can't show (HEIC): those are
  // turned into JPEGs too.
  if (!size && allowed(type) && (asset.fileSize ?? 0) <= BIG_BYTES) {
    return { uri: asset.uri, name, type, size: asset.fileSize }
  }
  const context = ImageManipulator.manipulate(asset.uri)
  if (size) context.resize(size)
  const saved = await (await context.renderAsync()).saveAsync({ compress: 0.8, format: SaveFormat.JPEG })
  return { uri: saved.uri, name: `${name.replace(/\.[^.]+$/, '') || 'receipt'}.jpg`, type: 'image/jpeg' }
}

/** Takes a photo. Null when it was cancelled; throws words to show when the camera isn't allowed. */
export async function takePhoto(): Promise<PickedFile | null> {
  const { granted } = await ImagePicker.requestCameraPermissionsAsync()
  if (!granted) throw new Problem('Settlr can’t use the camera. Allow it in the phone’s settings, or choose a photo.')
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 })
  return result.canceled ? null : photo(result.assets[0]!)
}

export async function choosePhoto(): Promise<PickedFile | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 })
  return result.canceled ? null : photo(result.assets[0]!)
}

export async function chooseFile(): Promise<PickedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: [...RECEIPT_TYPES], copyToCacheDirectory: true })
  if (result.canceled) return null
  const file = result.assets[0]!
  return { uri: file.uri, name: file.name, type: file.mimeType ?? '', size: file.size }
}

/** Sends the file to a Convex upload URL and returns its storage id. */
export async function uploadFile(url: string, file: PickedFile): Promise<string> {
  const blob = await (await fetch(file.uri)).blob()
  if (blob.size > MAX_RECEIPT_BYTES) throw new Problem('Receipts can be up to 10 MB.')
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': file.type }, body: blob })
  if (!response.ok) throw new Problem('The upload didn’t finish. Try again.')
  return ((await response.json()) as { storageId: string }).storageId
}
