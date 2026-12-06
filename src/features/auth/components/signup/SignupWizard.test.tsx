// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { RESEND_COOLDOWN_MS } from '@/config/constants'
import { api } from '@/infrastructure/api/client'
import { ApiError } from '@/infrastructure/api/errors'
import en from '@/locales/en.json'
import { SignupWizard } from './SignupWizard'

vi.mock('@/config/env', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/config/env')>()),
  isAuthBypass: () => false,
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('treats the legacy OTP_EXPIRED code as an expired signup OTP', async () => {
  const i18n = createInstance()
  await i18n.init({ lng: 'en', resources: { en: { translation: en } } })
  vi.spyOn(api, 'post')
    .mockResolvedValueOnce({ success: true })
    .mockRejectedValueOnce(new ApiError('OTP_EXPIRED', 400, 'Expired'))
  const queryClient = new QueryClient()

  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SignupWizard />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )

  fireEvent.change(screen.getByLabelText(en.auth.email), {
    target: { value: 'lemon@example.com' },
  })
  fireEvent.click(screen.getByRole('button', { name: en.auth.sendOtp }))
  const digits = within(
    await screen.findByRole('group', { name: en.auth.otpA11y }),
  ).getAllByRole<HTMLInputElement>('textbox')
  digits.forEach((input, index) => {
    fireEvent.change(input, { target: { value: '123456'[index] } })
  })
  fireEvent.click(screen.getByRole('button', { name: en.auth.verifyOtp }))

  await screen.findByRole('button', { name: en.auth.sendOtp })
  expect(screen.queryByRole('group', { name: en.auth.otpA11y })).toBeNull()
})

it('preserves the signup OTP after a failed resend and clears and focuses it on success', async () => {
  const i18n = createInstance()
  await i18n.init({ lng: 'en', resources: { en: { translation: en } } })
  const now = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  const email = 'lemon@example.com'
  const oldCode = '123456'
  const post = vi.spyOn(api, 'post').mockResolvedValue({ success: true })
  const queryClient = new QueryClient()

  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SignupWizard />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )

  const digits = () =>
    within(screen.getByRole('group', { name: en.auth.otpA11y })).getAllByRole<HTMLInputElement>(
      'textbox',
    )
  fireEvent.change(screen.getByLabelText(en.auth.email), { target: { value: email } })
  fireEvent.click(screen.getByRole('button', { name: en.auth.sendOtp }))
  await screen.findByRole('group', { name: en.auth.otpA11y })
  digits().forEach((input, index) => {
    fireEvent.change(input, { target: { value: oldCode[index] } })
  })

  clock.mockReturnValue(now + RESEND_COOLDOWN_MS)
  const resend = await screen.findByRole<HTMLButtonElement>('button', {
    name: en.auth.resendOtp,
  })
  post.mockRejectedValueOnce(new ApiError('TOO_MANY_REQUESTS', 429, 'Limit reached'))
  fireEvent.click(resend)
  await waitFor(() => {
    expect(post).toHaveBeenCalledTimes(2)
    expect(resend.disabled).toBe(false)
  })
  expect(
    digits()
      .map((input) => input.value)
      .join(''),
  ).toBe(oldCode)

  fireEvent.click(resend)
  await waitFor(() => {
    expect(digits().every((input) => input.value === '')).toBe(true)
    expect(document.activeElement).toBe(digits()[0])
  })
  expect(post).toHaveBeenLastCalledWith('/auth/request-otp', { email })
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Resend in/ }).disabled).toBe(true)
})
