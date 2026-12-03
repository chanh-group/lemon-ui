// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { ROUTES } from '@/config/constants'
import { api } from '@/infrastructure/api/client'
import { ApiError } from '@/infrastructure/api/errors'
import en from '@/locales/en.json'
import { ForgotPasswordWizard } from './ForgotPasswordWizard'

vi.mock('@/config/env', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/config/env')>()),
  isAuthBypass: () => false,
}))

const i18n = createInstance()
const email = 'lemon@example.com'
const otp = '654321'
const newPassword = 'NewPassword123'
const t = (key: keyof typeof en.auth) => en.auth[key]
const click = (key: keyof typeof en.auth) =>
  fireEvent.click(screen.getByRole('button', { name: t(key) }))
const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
const digits = () =>
  within(screen.getByRole('group', { name: t('otpA11y') })).getAllByRole<HTMLInputElement>(
    'textbox',
  )

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en: { translation: en } } })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function setup() {
  const post = vi.spyOn(api, 'post').mockResolvedValue({ success: true })
  const queryClient = new QueryClient()
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[ROUTES.forgotPassword]}>
          <Routes>
            <Route path={ROUTES.forgotPassword} element={<ForgotPasswordWizard />} />
            <Route path={ROUTES.login} element={<h1>Login page</h1>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return post
}

function sendEmail(value = email) {
  fill(t('email'), value)
  click('sendOtp')
}

function enterCode(code = otp) {
  digits().forEach((input, index) => {
    fireEvent.change(input, { target: { value: code[index] } })
  })
}

async function enterResetStep(post: ReturnType<typeof setup>) {
  sendEmail()
  await screen.findByText(/Step 2\/3/)
  post.mockResolvedValueOnce({ success: true, data: { valid: true } })
  enterCode()
  click('verifyOtp')
  await screen.findByText(/Step 3\/3/)
}

function fillPasswords(confirm = newPassword) {
  fill(t('newPassword'), newPassword)
  fill(t('confirmPassword'), confirm)
}

it('opens the password form only after reset OTP verification and submits the verified code', async () => {
  const post = setup()
  expect(screen.getByText(/Step 1\/3/)).toBeTruthy()
  sendEmail('Lemon@Example.com')
  await screen.findByText(/Step 2\/3/)
  expect(post).toHaveBeenLastCalledWith('/auth/forgot-password/otp', { email })
  expect(screen.queryByLabelText(t('newPassword'))).toBeNull()
  expect(screen.getByText(/We received a code request/).textContent).toContain(email)

  enterCode()
  post.mockResolvedValueOnce({ success: true, data: { valid: false } })
  click('verifyOtp')
  await screen.findByText(t('forgotInvalidOtp'))
  expect(screen.queryByLabelText(t('newPassword'))).toBeNull()
  expect(post).toHaveBeenLastCalledWith('/auth/verify-otp', { email, otp, purpose: 'reset' })

  post.mockResolvedValueOnce({ success: true, data: { valid: true } })
  click('verifyOtp')
  await screen.findByText(/Step 3\/3/)
  expect(screen.queryByRole('group', { name: t('otpA11y') })).toBeNull()
  fillPasswords('Mismatch123')
  click('resetPassword')
  await screen.findByText(en.errors.passwordMismatch)
  expect(post).toHaveBeenCalledTimes(3)

  fillPasswords()
  click('resetPassword')
  await screen.findByRole('heading', { name: 'Login page' })
  expect(post).toHaveBeenLastCalledWith('/auth/forgot-password/reset', { email, otp, newPassword })
})

it('keeps the email step on send failure and gives one message for unavailable OTPs', async () => {
  const post = setup()
  post.mockRejectedValueOnce(new ApiError('SERVICE_UNAVAILABLE', 503, 'Unavailable'))
  sendEmail()
  await screen.findByText(t('forgotOtpError'))
  expect(screen.getByText(/Step 1\/3/)).toBeTruthy()
  sendEmail()
  await screen.findByText(/Step 2\/3/)

  post.mockRejectedValueOnce(new ApiError('INVALID_OTP', 400, 'Invalid code'))
  enterCode()
  click('verifyOtp')
  await screen.findByText(t('forgotInvalidOtp'))
  expect(screen.getByText(/Step 2\/3/)).toBeTruthy()
  expect(screen.queryByText(/attempts left/)).toBeNull()
})

it('locks conflicting actions during verification and starts a fresh countdown after resend', async () => {
  const now = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  const post = setup()
  sendEmail()
  await screen.findByText(/Step 2\/3/)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Resend in/ }).disabled).toBe(true)

  clock.mockReturnValue(now + 61_000)
  const resend = await screen.findByRole<HTMLButtonElement>('button', { name: t('resendOtp') })
  let finishVerification!: (response: { success: boolean; data: { valid: boolean } }) => void
  post.mockReturnValueOnce(
    new Promise((resolve) => {
      finishVerification = resolve
    }),
  )
  enterCode()
  click('verifyOtp')
  await screen.findByRole('button', { name: t('verifying') })
  expect(resend.disabled).toBe(true)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: t('changeEmail') }).disabled).toBe(
    true,
  )
  fireEvent.click(resend)
  expect(post).toHaveBeenCalledTimes(2)

  await act(async () => finishVerification({ success: true, data: { valid: false } }))
  post.mockRejectedValueOnce(new ApiError('TOO_MANY_REQUESTS', 429, 'Limit reached'))
  click('resendOtp')
  await screen.findByText(t('forgotRateLimited'))
  expect(
    digits()
      .map((input) => input.value)
      .join(''),
  ).toBe(otp)
  click('resendOtp')
  await waitFor(() => expect(digits().every((input) => input.value === '')).toBe(true))
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Resend in/ }).disabled).toBe(true)
  expect(screen.getByText(/Time remaining for this code: about 2:00/)).toBeTruthy()
  expect(post).toHaveBeenLastCalledWith('/auth/forgot-password/otp', { email })
})

it('keeps the reset form after a 429 and clears it if the verified OTP expires', async () => {
  const post = setup()
  await enterResetStep(post)
  fillPasswords()
  post.mockRejectedValueOnce(new ApiError('TOO_MANY_REQUESTS', 429, 'Limit reached'))
  click('resetPassword')
  await screen.findByText(t('forgotRateLimited'))
  expect(screen.getByLabelText<HTMLInputElement>(t('newPassword')).value).toBe(newPassword)

  post.mockRejectedValueOnce(new ApiError('INVALID_OTP', 400, 'Expired code'))
  click('resetPassword')
  await screen.findByText(t('forgotInvalidOtp'))
  expect(screen.getByText(/Step 2\/3/)).toBeTruthy()
  expect(digits().every((input) => input.value === '')).toBe(true)
  expect(screen.queryByLabelText(t('newPassword'))).toBeNull()
})

it.each([0, 503])('offers recovery from an uncertain reset result (%s)', async (status) => {
  const post = setup()
  await enterResetStep(post)
  fillPasswords()
  post.mockRejectedValueOnce(new ApiError('RESET_ERROR', status, 'Unknown outcome'))
  click('resetPassword')
  await screen.findByText(t('forgotResetUncertain'), { exact: false })
  expect(screen.getByText(/Step 2\/3/)).toBeTruthy()
  expect(screen.getByRole('link', { name: t('backToLogin') }).getAttribute('href')).toBe(
    ROUTES.login,
  )
  expect(screen.queryByLabelText(t('newPassword'))).toBeNull()
  expect(post).toHaveBeenCalledTimes(3)
})

it('clears the verified code on Back and starts over when changing email', async () => {
  const post = setup()
  await enterResetStep(post)
  fillPasswords()
  click('forgotBackToOtp')
  expect(digits().every((input) => input.value === '')).toBe(true)
  expect(screen.queryByLabelText(t('newPassword'))).toBeNull()
  click('changeEmail')
  expect(screen.getByLabelText<HTMLInputElement>(t('email')).value).toBe('')

  const changedEmail = 'other@example.com'
  sendEmail(changedEmail)
  await screen.findByText(/Step 2\/3/)
  expect(screen.getByText(/We received a code request/).textContent).toContain(changedEmail)
  expect(post).toHaveBeenLastCalledWith('/auth/forgot-password/otp', { email: changedEmail })
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Resend in/ }).disabled).toBe(true)
})
