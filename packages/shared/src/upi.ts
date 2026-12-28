/**
 * Paying over UPI (India): a upi://pay link opens GPay, PhonePe, Paytm or
 * any UPI app with the payee and amount filled in; a QR code of it does the
 * same for another phone. Only for INR.
 */
export function upiLink({
  upiId,
  name,
  amountCents,
  note = 'Settlr settle-up',
}: {
  upiId: string
  name: string
  amountCents: number
  note?: string
}) {
  // %20, not URLSearchParams' "+", which some UPI apps show as it is.
  return `upi://pay?${Object.entries({
    pa: upiId,
    pn: name,
    am: (amountCents / 100).toFixed(2),
    cu: 'INR',
    tn: note.slice(0, 50),
  })
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&')}`
}
