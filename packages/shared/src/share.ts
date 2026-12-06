// Messages to share outside Settlr: a request to be paid, and a group's
// settle-up plan, sent through WhatsApp's own share link (no API, so
// nothing to pay for or sign up to). Amounts arrive already formatted.

/** A link that opens WhatsApp with `text` ready to send to anyone. */
export function whatsappLink(text: string) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}

/** "Hi Rahul! For the Goa trip you owe me ₹2,340.00. ..." */
export function payRequestMessage({
  toName,
  amount,
  where,
  url,
}: {
  toName: string
  amount: string
  /** The group's name, or null for a one-on-one balance. */
  where: string | null
  url: string
}) {
  const first = toName.split(/\s+/)[0] || toName
  const owe = where ? `For ${where} you owe me ${amount}.` : `You owe me ${amount}.`
  return `Hi ${first}! ${owe} Here’s what it’s for, and a quick way to pay: ${url}`
}

/** A group's settle-up plan as a message for its chat. */
export function settlePlanMessage({
  groupName,
  lines,
  url,
}: {
  groupName: string
  lines: Array<{ from: string; to: string; amount: string }>
  url?: string | null
}) {
  if (lines.length === 0) return `${groupName}: everyone is square.`
  const plan = lines.map((l) => `• ${l.from} → ${l.to}: ${l.amount}`).join('\n')
  return `${groupName}: to settle up\n${plan}${url ? `\n\nDetails: ${url}` : ''}`
}
