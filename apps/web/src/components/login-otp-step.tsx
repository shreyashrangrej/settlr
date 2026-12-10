'use client'

import { REGEXP_ONLY_DIGITS } from 'input-otp'
import { ArrowLeft, RotateCw } from 'lucide-react'

import { Button } from '#/components/ui/button'
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from '#/components/ui/input-otp'
import { Spinner } from '#/components/ui/spinner'

const OTP_LENGTH = 6
const authButtonStyle = 'h-10 w-full sm:h-10'

export function LoginOtpStep({
  email,
  otp,
  onOtpChange,
  onVerify,
  onChangeEmail,
  onResend,
  busy,
  verifying,
  resendIn,
  fieldError,
  headingStyle,
}: {
  email: string
  otp: string
  onOtpChange: (value: string) => void
  onVerify: (code: string) => void
  onChangeEmail: () => void
  onResend: () => void
  busy: boolean
  verifying: boolean
  resendIn: number
  fieldError: string | null
  headingStyle: string
}) {
  return (
    <>
      <header className="grid gap-1.5">
        <h2 className={headingStyle}>Check your inbox</h2>
        <p className="text-sm text-pretty text-muted-foreground">
          Enter the {OTP_LENGTH}-digit code we sent to{' '}
          <span className="font-medium break-words text-foreground">{email.trim()}</span>.
        </p>
      </header>

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          onVerify(otp)
        }}
        className="grid gap-4"
      >
        <div className="grid gap-2">
          <InputOTP
            maxLength={OTP_LENGTH}
            pattern={REGEXP_ONLY_DIGITS}
            value={otp}
            onChange={onOtpChange}
            onComplete={onVerify}
            autoFocus
            autoComplete="one-time-code"
            aria-label="One-time code"
            disabled={verifying}
            aria-invalid={fieldError ? true : undefined}
            containerClassName="w-full"
          >
            <InputOTPGroup className="grid w-full grid-cols-6 gap-2">
              {Array.from({ length: OTP_LENGTH }, (_, i) => (
                <InputOTPSlot
                  key={i}
                  index={i}
                  aria-invalid={fieldError ? true : undefined}
                  className="h-12 w-full rounded-lg border border-transparent bg-muted text-xl font-semibold tabular-nums first:rounded-lg first:border-l last:rounded-lg data-[active=true]:bg-field dark:bg-raised dark:data-[active=true]:bg-field"
                />
              ))}
            </InputOTPGroup>
          </InputOTP>
          {fieldError && <p className="text-xs text-destructive">{fieldError}</p>}
        </div>

        <Button
          type="submit"
          className={authButtonStyle}
          disabled={busy || otp.length < OTP_LENGTH}
        >
          {verifying && <Spinner />}
          Verify and sign in
        </Button>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={onChangeEmail}>
            <ArrowLeft />
            Different email
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-mr-2"
            disabled={busy || resendIn > 0}
            onClick={onResend}
          >
            <RotateCw />
            {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
          </Button>
        </div>
      </form>
    </>
  )
}
