import { useState } from 'react'
import { LoaderCircleIcon as Loader2IconData } from '@hugeicons/core-free-icons'
import { createIcon } from '@/components/icons/hugeIcon'
const Loader2Icon = createIcon(Loader2IconData)
import { useTranslation } from 'react-i18next'
import { OTP_LENGTH, OTP_REGEX } from '@/config/constants'
import { Button } from '@/components/ui/button'
import { OtpInputGroup } from './OtpInputGroup'
import { formatCountdown } from '@/features/auth/hooks/useOtpCountdown'

type OtpStepProps = {
  email: string
  autoFocus?: boolean
  attemptsLeft?: number
  deliveryMessage?: string
  hint?: string
  estimatedValidity?: boolean
  validitySecondsLeft: number
  resendSecondsLeft: number
  canResend: boolean
  isVerifying: boolean
  isResending: boolean
  onVerify: (otp: string) => void
  onResend: () => void
  onChangeEmail: () => void
}

export function OtpStep({
  email,
  autoFocus,
  attemptsLeft,
  deliveryMessage,
  hint,
  estimatedValidity = false,
  validitySecondsLeft,
  resendSecondsLeft,
  canResend,
  isVerifying,
  isResending,
  onVerify,
  onResend,
  onChangeEmail,
}: OtpStepProps) {
  const { t } = useTranslation()
  const [otpDigits, setOtpDigits] = useState<string[]>(() =>
    Array.from({ length: OTP_LENGTH }, () => ''),
  )

  const [formatError, setFormatError] = useState(false)
  const isPending = isVerifying || isResending

  const handleSubmit = () => {
    if (isPending) return
    const otp = otpDigits.join('')
    if (!OTP_REGEX.test(otp)) {
      setFormatError(true)
      return
    }
    onVerify(otp)
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        handleSubmit()
      }}
      className="flex w-full flex-col gap-3"
    >
      <p className="text-sm text-muted-foreground">
        {deliveryMessage ?? t('auth.otpSentTo', { email })}{' '}
        <button
          type="button"
          onClick={onChangeEmail}
          disabled={isPending}
          className="cursor-pointer text-primary underline-offset-4 hover:underline disabled:opacity-50"
        >
          {t('auth.changeEmail')}
        </button>
      </p>
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}

      <p className="text-sm font-medium">{t('auth.enterOtp')}</p>
      <OtpInputGroup
        value={otpDigits}
        autoFocus={autoFocus}
        onChange={(digits) => {
          setOtpDigits(digits)
          setFormatError(false)
        }}
        invalid={formatError}
        disabled={isPending}
      />
      {formatError && (
        <p role="alert" className="text-sm text-destructive">
          {t('auth.errorOtpLength')}
        </p>
      )}

      {validitySecondsLeft > 0 && (
        <p className="text-sm tabular-nums text-muted-foreground">
          {t(estimatedValidity ? 'auth.forgotOtpEstimatedValidity' : 'auth.otpValidFor', {
            time: formatCountdown(validitySecondsLeft),
          })}
        </p>
      )}
      {estimatedValidity && validitySecondsLeft === 0 && (
        <p className="text-sm text-muted-foreground">{t('auth.forgotOtpMayHaveExpired')}</p>
      )}

      {attemptsLeft !== undefined && attemptsLeft <= 3 && attemptsLeft > 0 && (
        <p role="status" className="text-sm font-medium text-destructive">
          {t('auth.attemptsLeft', { count: attemptsLeft })}
        </p>
      )}

      <Button type="submit" size="lg" className="w-full" disabled={isPending}>
        {isVerifying ? (
          <>
            <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            {t('auth.verifying')}
          </>
        ) : (
          t('auth.verifyOtp')
        )}
      </Button>

      <Button
        type="button"
        variant="ghost"
        className="w-full"
        disabled={!canResend || isPending}
        onClick={onResend}
      >
        {isResending
          ? t('auth.sendingOtp')
          : canResend
            ? t('auth.resendOtp')
            : t('auth.resendIn', { time: formatCountdown(resendSecondsLeft) })}
      </Button>
    </form>
  )
}
