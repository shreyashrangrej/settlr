// How friend requests and group invites find the person they're for: the
// address someone typed has to match the one the recipient signs in with.
// Gmail ignores dots and anything after a "+" in the part before the @, and
// googlemail.com is the same as gmail.com, so "Jo.Doe+trip@googlemail.com"
// reaches the same inbox as "jodoe@gmail.com", which is what Google sign-in
// reports. Other providers' addresses are only lowercased.
export function emailKey(email: string) {
  const lower = email.trim().toLowerCase()
  const at = lower.lastIndexOf('@')
  if (at < 1) return lower
  const local = lower.slice(0, at)
  const domain = lower.slice(at + 1)
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    return `${local.split('+')[0].replaceAll('.', '')}@gmail.com`
  }
  return lower
}

/**
 * The values to look a recipient's requests up under: the key (what new
 * rows store) and, for rows from before keys, the address as it was typed.
 */
export function emailKeys(email: string) {
  return [...new Set([emailKey(email), email.trim().toLowerCase()])]
}

export function sameEmail(a: string, b: string) {
  return emailKey(a) === emailKey(b)
}

/** Whether a member "name" someone typed is really an email address. */
export function looksLikeEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}
