// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { afterEach, expect, it, vi } from 'vitest'
import en from '@/locales/en.json'
import { InfoStep } from './InfoStep'

afterEach(cleanup)

it('suggests a normalized username and rejects dots and hyphens in the form', async () => {
  const i18n = createInstance()
  await i18n.init({ lng: 'en', resources: { en: { translation: en } } })
  const submit = vi.fn()
  render(
    <I18nextProvider i18n={i18n}>
      <InfoStep
        email="Jane.Doe-x@example.com"
        isPending={false}
        attemptsLeft={5}
        onSubmit={submit}
      />
    </I18nextProvider>,
  )
  const username = screen.getByLabelText(en.auth.username) as HTMLInputElement
  for (const label of [
    en.auth.fullName,
    en.auth.username,
    en.auth.password,
    en.auth.confirmPassword,
  ]) {
    expect(screen.getByLabelText(label).tagName).toBe('INPUT')
  }
  expect(username.value).toBe('janedoex')
  fireEvent.change(screen.getByLabelText(en.auth.fullName), { target: { value: 'Jane Doe' } })
  fireEvent.change(screen.getByLabelText(en.auth.password), { target: { value: 'password123' } })
  fireEvent.change(screen.getByLabelText(en.auth.confirmPassword), {
    target: { value: 'password123' },
  })
  for (const value of ['jane.doe', 'jane-doe']) {
    fireEvent.change(username, { target: { value } })
    fireEvent.click(screen.getByRole('button', { name: en.auth.createAccount }))
    await waitFor(() => expect(screen.getByText(en.errors.usernameRule)).toBeTruthy())
    expect(submit).not.toHaveBeenCalled()
  }
  fireEvent.change(username, { target: { value: ' Jane_Doe ' } })
  fireEvent.click(screen.getByRole('button', { name: en.auth.createAccount }))
  await waitFor(() =>
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({ username: 'jane_doe' }),
      expect.anything(),
    ),
  )
})
