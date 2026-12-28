// Tags on an expense ("goa-trip", "work"), cleaned the same way Convex does
// (convex/lib/input.ts): lowercase, no leading #, spaces become hyphens.

export const MAX_TAGS = 5
export const TAG_MAX = 24

export function cleanTag(text: string) {
  return text.trim().toLowerCase().replace(/^#+/, '').replace(/\s+/g, '-').slice(0, TAG_MAX)
}

/** `tags` with what was typed added: one tag, or several with commas between. */
export function addTags(tags: Array<string>, typed: string) {
  const added = typed.split(',').map(cleanTag).filter(Boolean)
  return [...new Set([...tags, ...added])].slice(0, MAX_TAGS)
}
