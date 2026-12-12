// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it } from 'vitest'
import { LanguageProvider } from '@/app/providers/LanguageProvider'
import { ThemeProvider } from '@/app/providers/ThemeProvider'
import { AuthLayout } from './AuthLayout'

afterEach(cleanup)

it('places the holiday decorations behind an accessible sign-in form', () => {
  render(
    <MemoryRouter>
      <ThemeProvider>
        <LanguageProvider>
          <AuthLayout title="Sign in" subtitle="Welcome back">
            <button type="button">Continue</button>
          </AuthLayout>
        </LanguageProvider>
      </ThemeProvider>
    </MemoryRouter>,
  )

  const backdrop = screen.getByRole('main').querySelector('[data-surface="auth"]')
  expect(backdrop?.getAttribute('aria-hidden')).toBe('true')
  expect(backdrop?.querySelector('svg')).toBeTruthy()
  expect(
    screen.getByRole('button', { name: 'Continue' }).closest('[aria-hidden="true"]'),
  ).toBeNull()
})
