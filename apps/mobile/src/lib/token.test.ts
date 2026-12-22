import { expect, test } from 'vitest'

import { askForToken } from '@settlr/shared/token'

type Answer = Awaited<ReturnType<Parameters<typeof askForToken>[0]>>

/** Answers in turn; the waits in between are noted, not waited. */
function asking(answers: Array<Answer | Error>) {
  const waits: Array<number> = []
  const token = askForToken(
    async () => {
      const answer = answers.shift()!
      if (answer instanceof Error) throw answer
      return answer
    },
    async (ms) => void waits.push(ms),
  )
  return { token, waits }
}
const found = { data: { token: 'jwt' }, error: null }
const failed = (status: number) => ({ data: null, error: { status } })

test('a token is there at the first try', async () => {
  const { token, waits } = asking([found])
  expect(await token).toBe('jwt')
  expect(waits).toEqual([])
})

test('no connection, or a server in trouble: it asks again, up to ten seconds apart', async () => {
  const offline = new TypeError('Network request failed')
  const { token, waits } = asking([offline, offline, failed(500), failed(429), failed(503), offline, found])
  expect(await token).toBe('jwt')
  expect(waits).toEqual([1000, 2000, 4000, 8000, 10_000, 10_000])
})

test('a session that has ended gives none, without asking again', async () => {
  const { token, waits } = asking([new TypeError('Network request failed'), failed(401), found])
  expect(await token).toBeNull()
  expect(waits).toEqual([1000])
})
