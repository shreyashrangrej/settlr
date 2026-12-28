// Digital Asset Links: tells Android that the app may open this site's
// /join and /bill links itself. ANDROID_CERT_SHA256 is the fingerprint of the
// key the released APKs are signed with. Unset, nothing is claimed and links
// open in the browser: never set it to the public debug key's fingerprint,
// which any app can be signed with.
export const dynamic = 'force-dynamic'

export function GET() {
  const fingerprints = (process.env.ANDROID_CERT_SHA256 ?? '')
    .split(',')
    .map((f) => f.trim().toUpperCase())
    .filter((f) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(f))
  if (fingerprints.length === 0) return Response.json([])
  return Response.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'com.settlr.app',
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ])
}
