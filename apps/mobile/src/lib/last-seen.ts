// The last answers Home, Groups and Friends got, kept on the phone so the
// app opens on your last known balances instead of empty shapes while it
// connects. The live ones replace them as soon as they're in.
//
// It's one JSON file: one entry per query, the latest arguments only, for
// one account and one version of the app (a newer version may expect
// something else in an answer, and shouldn't trip over an old one).

export type SavedFile = {
  read: () => string | null
  write: (text: string) => void
  clear: () => void
}

type Entry = { args: string; value: unknown }
type Saved = { user: string; version: string; answers: Record<string, Entry> }

/** Changes come in bursts (every list at once at the start): write them together. */
const WRITE_AFTER_MS = 1000

function parse(text: string | null, user: string, version: string): Record<string, Entry> {
  if (!text) return {}
  try {
    const saved = JSON.parse(text) as Partial<Saved> | null
    if (saved?.user !== user || saved.version !== version) return {}
    const { answers } = saved
    return typeof answers === 'object' && answers !== null && !Array.isArray(answers) ? answers : {}
  } catch {
    return {}
  }
}

export type LastSeen = ReturnType<typeof openLastSeen>

/** What `user` saw last. Someone else's, or another version's, is ignored. */
export function openLastSeen(file: SavedFile, user: string, version: string) {
  const answers = parse(file.read(), user, version)
  let timer: ReturnType<typeof setTimeout> | undefined

  return {
    /** The last answer to `query`, if it was asked with the same arguments. */
    get(query: string, args: string): unknown {
      const entry = answers[query]
      return entry?.args === args ? entry.value : undefined
    },
    set(query: string, args: string, value: unknown) {
      answers[query] = { args, value }
      timer ??= setTimeout(() => {
        timer = undefined
        file.write(JSON.stringify({ user, version, answers } satisfies Saved))
      }, WRITE_AFTER_MS)
    },
    /** Drops what isn't written yet (signing out deletes the file). */
    close() {
      clearTimeout(timer)
      timer = undefined
    },
  }
}
