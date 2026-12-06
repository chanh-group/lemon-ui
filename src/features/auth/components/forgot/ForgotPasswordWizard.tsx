import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { OTP_TTL_MS, ROUTES } from '@/config/constants'
import { ERROR_CODES } from '@/infrastructure/api/error-codes'
import type { ForgotStep, ResetPasswordInput } from '@/domain/auth'
import { useForgotOtp, useResetPassword, useVerifyOtp } from '@/features/auth/hooks/useAuth'
import { useOtpCountdown } from '@/features/auth/hooks/useOtpCountdown'
import { isUncertainApiError, type ApiError } from '@/infrastructure/api/errors'
import { EmailStep } from '@/features/auth/components/signup/EmailStep'
import { OtpStep } from '@/features/auth/components/otp/OtpStep'
import { ResetPasswordStep } from './ResetPasswordStep'

type OtpAttempt = { email: string; requestedAt: number }
type WizardState =
  | { step: 'email' }
  | (OtpAttempt & { step: 'otp' })
  | (OtpAttempt & { step: 'reset'; verifiedOtp: string })

function isRateLimited(error: ApiError) {
  return error.code === ERROR_CODES.TOO_MANY_REQUESTS || error.status === 429
}

export function ForgotPasswordWizard() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [state, setState] = useState<WizardState>({ step: 'email' })
  const [notice, setNotice] = useState<string | null>(null)
  const inFlight = useRef(false)

  const forgotPassword = useForgotOtp()
  const verifyOtp = useVerifyOtp()
  const resetPassword = useResetPassword()
  const resend = useOtpCountdown()
  const validity = useOtpCountdown(OTP_TTL_MS)

  const stepLabels: Record<ForgotStep, string> = {
    email: `${t('auth.forgotStep', { current: 1 })} — ${t('auth.email')}`,
    otp: `${t('auth.forgotStep', { current: 2 })} — ${t('auth.otpStepName')}`,
    reset: `${t('auth.forgotStep', { current: 3 })} — ${t('auth.resetPassword')}`,
  }

  // Serialize mutations and navigation within this wizard. Mutation callbacks
  // belong to this mounted observer, so they are discarded on route exit.
  const beginRequest = () => {
    if (inFlight.current) return false
    inFlight.current = true
    setNotice(null)
    return true
  }
  const finishRequest = () => {
    inFlight.current = false
  }

  const handleSendOtp = (target: string) => {
    if (!beginRequest()) return
    const email = target.trim().toLowerCase()
    const requestedAt = Date.now()
    forgotPassword.mutate(
      { email },
      {
        onSuccess: () => {
          resend.start()
          validity.start(requestedAt)
          setState({ step: 'otp', email, requestedAt })
        },
        onError: (error) => {
          setNotice(isRateLimited(error) ? 'auth.forgotRateLimited' : 'auth.forgotOtpError')
        },
        onSettled: finishRequest,
      },
    )
  }

  const handleVerify = (otp: string) => {
    if (state.step !== 'otp' || !beginRequest()) return
    const { email, requestedAt } = state
    verifyOtp.mutate(
      { email, otp, purpose: 'reset' },
      {
        onSuccess: (valid) => {
          if (valid === true) {
            setState({ step: 'reset', email, requestedAt, verifiedOtp: otp })
          } else {
            setNotice('auth.forgotInvalidOtp')
          }
        },
        onError: (error) => {
          setNotice(
            error.code === ERROR_CODES.INVALID_OTP
              ? 'auth.forgotInvalidOtp'
              : isRateLimited(error)
                ? 'auth.forgotRateLimited'
                : 'auth.errorVerifyOtp',
          )
        },
        onSettled: () => {
          verifyOtp.reset()
          finishRequest()
        },
      },
    )
  }

  const handleChangeEmail = () => {
    if (inFlight.current) return
    setState({ step: 'email' })
    setNotice(null)
    resend.reset()
    validity.reset()
  }

  const handleBackToOtp = () => {
    if (state.step !== 'reset' || inFlight.current) return
    setState({ step: 'otp', email: state.email, requestedAt: state.requestedAt })
    setNotice(null)
  }

  const handleReset = (values: ResetPasswordInput) => {
    if (state.step !== 'reset' || !beginRequest()) return
    const { email, requestedAt, verifiedOtp } = state
    resetPassword.mutate(
      { email, otp: verifiedOtp, newPassword: values.newPassword },
      {
        onSuccess: () => {
          toast.success(t('auth.resetSuccess'))
          navigate(ROUTES.login, { replace: true })
        },
        onError: (error) => {
          if (error.code === ERROR_CODES.INVALID_OTP || isUncertainApiError(error)) {
            setState({ step: 'otp', email, requestedAt })
            setNotice(
              error.code === ERROR_CODES.INVALID_OTP
                ? 'auth.forgotInvalidOtp'
                : 'auth.forgotResetUncertain',
            )
            return
          }
          setNotice(isRateLimited(error) ? 'auth.forgotRateLimited' : 'auth.errorResetPassword')
        },
        onSettled: () => {
          resetPassword.reset()
          finishRequest()
        },
      },
    )
  }

  return (
    <div className="flex w-full flex-col gap-4">
      <p className="text-sm text-muted-foreground">{stepLabels[state.step]}</p>
      {notice && (
        <div role="alert" className="text-sm text-destructive">
          {t(notice)}{' '}
          {notice === 'auth.forgotResetUncertain' && (
            <Link to={ROUTES.login} className="font-medium underline underline-offset-4">
              {t('auth.backToLogin')}
            </Link>
          )}
        </div>
      )}

      {state.step === 'email' && (
        <EmailStep isPending={forgotPassword.isPending} onSubmit={handleSendOtp} />
      )}

      {state.step === 'otp' && (
        <OtpStep
          key={state.requestedAt}
          email={state.email}
          deliveryMessage={t('auth.forgotOtpRequestedFor', { email: state.email })}
          hint={t('auth.forgotOtpLatestOnly')}
          estimatedValidity
          validitySecondsLeft={validity.secondsLeft}
          resendSecondsLeft={resend.secondsLeft}
          canResend={resend.canResend}
          isVerifying={verifyOtp.isPending}
          isResending={forgotPassword.isPending}
          onVerify={handleVerify}
          onResend={() => {
            if (resend.canResend) handleSendOtp(state.email)
          }}
          onChangeEmail={handleChangeEmail}
        />
      )}

      {state.step === 'reset' && (
        <ResetPasswordStep
          email={state.email}
          isPending={resetPassword.isPending}
          mayHaveExpired={validity.secondsLeft === 0}
          onSubmit={handleReset}
          onBack={handleBackToOtp}
        />
      )}
    </div>
  )
}
