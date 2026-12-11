import { describe, expect, it } from 'vitest'
import { ERROR_CODES, LEGACY_ERROR_CODES } from './error-codes'

describe('UI error codes', () => {
  it('keeps backend error code strings unchanged', () => {
    expect(ERROR_CODES).toEqual({
      CONTACT_UNAVAILABLE: 'CONTACT_UNAVAILABLE',
      UNAUTHORIZED: 'UNAUTHORIZED',
      INVALID_SESSION: 'INVALID_SESSION',
      INVALID_OTP: 'INVALID_OTP',
      USER_ALREADY_EXISTS: 'USER_ALREADY_EXISTS',
      CONFLICT: 'CONFLICT',
      TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',
      CALL_INVALID_STATE: 'CALL_INVALID_STATE',
      CALL_NOT_FOUND: 'CALL_NOT_FOUND',
      FRIEND_REQUEST_NOT_FOUND: 'FRIEND_REQUEST_NOT_FOUND',
      MESSAGE_NOT_FOUND: 'MESSAGE_NOT_FOUND',
      NOT_PARTICIPANT: 'NOT_PARTICIPANT',
      STORY_NOT_FOUND: 'STORY_NOT_FOUND',
      STORY_VIEW_FORBIDDEN: 'STORY_VIEW_FORBIDDEN',
    })
  })

  it('retains OTP_EXPIRED only as a legacy unsupported backend code', () => {
    expect(LEGACY_ERROR_CODES.OTP_EXPIRED).toBe('OTP_EXPIRED')
    expect(ERROR_CODES).not.toHaveProperty('OTP_EXPIRED')
  })
})
