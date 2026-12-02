// Universal search's matching, shared by the backend (convex/search.ts),
// which decides what matches, and the apps, which highlight why.

/** Lowercase words: letters and digits, so "Rohan's" is "rohan", "s". */
export function searchWords(text: string) {
  return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
}

/** Whether every word typed starts a word of `text` ("ta ho" finds "Taxi home"). */
export function matchesAll(needles: Array<string>, text: string) {
  const have = searchWords(text)
  return needles.length > 0 && needles.every((n) => have.some((w) => w.startsWith(n)))
}

/**
 * `text` cut into runs, `match` marking the start of each word that a
 * word of `query` begins: "taxi" in "Airport taxi" → "Airport ", [tax]"i"
 * for "tax".
 */
export function highlightParts(text: string, query: string) {
  const needles = searchWords(query).sort((a, b) => b.length - a.length)
  const parts: Array<{ text: string; match: boolean }> = []
  const push = (run: string, match: boolean) => {
    if (!run) return
    const last = parts.at(-1)
    if (last && last.match === match) last.text += run
    else parts.push({ text: run, match })
  }
  let at = 0
  for (const word of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const start = word.index
    const lower = word[0].toLowerCase()
    const needle = needles.find((n) => lower.startsWith(n))
    // Lowercasing can change a word's length; only mark when it doesn't.
    if (!needle || lower.length !== word[0].length) continue
    push(text.slice(at, start), false)
    push(text.slice(start, start + needle.length), true)
    at = start + needle.length
  }
  push(text.slice(at), false)
  return parts
}
