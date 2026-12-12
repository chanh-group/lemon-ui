import { describe, expect, it } from 'vitest'
import { env, isAuthBypass } from './env'

describe('test environment isolation', () => {
  it('defaults VITE_APP_ENV away from dev auth-bypass regardless of local .env', () => {
    expect(env.APP_ENV).toBe('production')
    expect(isAuthBypass()).toBe(false)
  })
})
