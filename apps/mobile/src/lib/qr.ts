// The encoder alone: the package's own entry brings canvas and file writers.
import { create } from 'qrcode/lib/core/qrcode'

/** A QR code as one SVG path, on a grid of `size` by `size`. */
export function qrPath(text: string) {
  const { modules } = create(text, { errorCorrectionLevel: 'M' })
  let path = ''
  for (let y = 0; y < modules.size; y++) {
    for (let x = 0; x < modules.size; x++) {
      if (!modules.get(y, x)) continue
      // Dark squares side by side are drawn as one, so no hairlines show.
      let width = 1
      while (x + width < modules.size && modules.get(y, x + width)) width++
      path += `M${x} ${y}h${width}v1h-${width}z`
      x += width
    }
  }
  return { size: modules.size, path }
}
