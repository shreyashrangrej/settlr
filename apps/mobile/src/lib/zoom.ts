// The math behind looking closely at a receipt (components/zoom-image.tsx).

export type View2D = { scale: number; x: number; y: number }

export const MAX_ZOOM = 5

/** Two fingers moved `ratio` times as far apart since `start`. */
export function pinch(start: View2D, ratio: number): View2D {
  const scale = Math.min(MAX_ZOOM, Math.max(0.8, start.scale * ratio))
  const by = scale / start.scale
  return { scale, x: start.x * by, y: start.y * by }
}

/** Where it comes to rest: never smaller than the frame, nor dragged out of it. */
export function settle(view: View2D, frame: { width: number; height: number }): View2D {
  const scale = Math.max(1, view.scale)
  const limit = (size: number) => (size * (scale - 1)) / 2
  const keep = (v: number, max: number) => Math.min(max, Math.max(-max, v)) + 0
  return { scale, x: keep(view.x, limit(frame.width)), y: keep(view.y, limit(frame.height)) }
}
