// Lightweight email check matching Zod 4's `z.email()` (used by
// `emailOtpRequest` in `@settlr/shared/schemas`) without pulling Zod into
// anonymous client bundles like the landing page.
export const EMAIL_RE =
  /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/
