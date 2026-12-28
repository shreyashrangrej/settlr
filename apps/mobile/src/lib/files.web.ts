// The web build (the browser tests) downloads instead; files.ts is the app's.

function download(href: string, name: string) {
  const link = document.createElement('a')
  link.href = href
  link.download = name
  link.click()
}

export async function shareDownload(url: string, name: string, _mimeType: string) {
  download(url, name)
}

export async function shareText(text: string, name: string, mimeType: string) {
  download(URL.createObjectURL(new Blob([text], { type: mimeType })), name)
}

export async function saveText(text: string, name: string, mimeType: string) {
  await shareText(text, name, mimeType)
  return true
}
