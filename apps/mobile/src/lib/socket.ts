// Convex holds everything back while it waits for the token it signs in
// with, but only on the connection it's making at that moment: if that one
// fails, the next goes ahead without a token, and every list on screen is
// refused ("Sign in to continue"). That's what happens when the app is opened
// without a signal and gets one. So its connections are made here, and while
// a token is being fetched (`hold`) a new one waits for it.

/** What one Convex client connects with. */
export function patientSockets() {
  let held: symbol | null = null
  let waiting: PatientSocket | null = null
  let ended = false

  /** What Convex uses of a WebSocket, for its `webSocketConstructor`. */
  class PatientSocket {
    onopen: ((event: Event) => void) | null = null
    onclose: ((event: Pick<CloseEvent, 'code' | 'reason'>) => void) | null = null
    onerror: ((event: Event) => void) | null = null
    onmessage: ((event: MessageEvent) => void) | null = null
    private url: string | URL
    private socket: WebSocket | null = null

    constructor(url: string | URL) {
      this.url = url
      if (ended) return
      // Convex gives up on one that takes long and makes another: the latest counts.
      if (held) waiting = this
      else this.connect()
    }

    connect() {
      const socket = new WebSocket(this.url)
      this.socket = socket
      socket.onopen = (event) => this.onopen?.(event)
      socket.onclose = (event) => this.onclose?.(event)
      socket.onerror = (event) => this.onerror?.(event)
      socket.onmessage = (event) => this.onmessage?.(event)
    }

    send(data: string) {
      this.socket?.send(data)
    }

    close() {
      if (this.socket) return this.socket.close()
      if (waiting === this) waiting = null
      queueMicrotask(() => this.onclose?.({ code: 1000, reason: '' }))
    }
  }

  return {
    PatientSocket,

    /** No new connections until `release` is called with what this returns, or with a later one's. */
    hold() {
      return (held = Symbol())
    },

    release(hold: symbol) {
      if (hold !== held) return
      held = null
      waiting?.connect()
      waiting = null
    },

    /** No new connections any more: the client is done with. */
    end() {
      ended = true
      waiting = null
    },
  }
}
