import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { patientSockets } from './socket'

/** The phone's own WebSocket: the ones made, and what was sent on them. */
let made: Array<FakeSocket> = []
class FakeSocket {
  onopen?: (event: unknown) => void
  onclose?: (event: unknown) => void
  onerror?: (event: unknown) => void
  onmessage?: (event: unknown) => void
  sent: Array<string> = []
  url: string
  constructor(url: string) {
    this.url = url
    made.push(this)
  }
  send(data: string) {
    this.sent.push(data)
  }
  close() {
    this.onclose?.({ code: 1000, reason: 'closed' })
  }
}

beforeEach(() => {
  made = []
  vi.stubGlobal('WebSocket', FakeSocket)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

test('with nothing to wait for, it is a plain connection', () => {
  const { PatientSocket } = patientSockets()
  const socket = new PatientSocket('wss://example')
  expect(made.map((s) => s.url)).toEqual(['wss://example'])
  const heard: Array<unknown> = []
  socket.onopen = () => heard.push('open')
  socket.onmessage = (event) => heard.push(event.data)
  socket.onerror = () => heard.push('error')
  socket.onclose = (event) => heard.push(event.reason)
  made[0].onopen!({})
  made[0].onmessage!({ data: 'hello' })
  made[0].onerror!({})
  socket.send('hi')
  socket.close()
  expect(heard).toEqual(['open', 'hello', 'error', 'closed'])
  expect(made[0].sent).toEqual(['hi'])
})

test('while a token is on its way, new connections wait for it, and only the latest is made', () => {
  const { PatientSocket, hold, release } = patientSockets()
  // Already being made when the token is asked for: that one goes on.
  new PatientSocket('wss://first')
  const token = hold()
  new PatientSocket('wss://second')
  new PatientSocket('wss://third')
  expect(made.map((s) => s.url)).toEqual(['wss://first'])

  release(token)
  expect(made.map((s) => s.url)).toEqual(['wss://first', 'wss://third'])
  new PatientSocket('wss://fourth')
  expect(made).toHaveLength(3)
})

test('an earlier token asked for doesn’t let through what waits for a later one', () => {
  const { PatientSocket, hold, release } = patientSockets()
  const earlier = hold()
  const later = hold()
  new PatientSocket('wss://example')
  release(earlier)
  expect(made).toHaveLength(0)
  release(later)
  expect(made).toHaveLength(1)
})

test('one closed while it waits is never made', async () => {
  const { PatientSocket, hold, release } = patientSockets()
  const token = hold()
  const socket = new PatientSocket('wss://example')
  const closed = new Promise((resolve) => (socket.onclose = resolve))
  socket.close()
  expect(await closed).toEqual({ code: 1000, reason: '' })
  release(token)
  expect(made).toHaveLength(0)
})

test('clients don’t wait for each other, and one that has ended never connects again', () => {
  const alice = patientSockets()
  const bob = patientSockets()
  const token = alice.hold()
  new alice.PatientSocket('wss://alice')
  new bob.PatientSocket('wss://bob')
  expect(made.map((s) => s.url)).toEqual(['wss://bob'])

  alice.end()
  alice.release(token)
  new alice.PatientSocket('wss://alice-again')
  expect(made.map((s) => s.url)).toEqual(['wss://bob'])
})
