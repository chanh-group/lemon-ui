export const GROUP_CALL = {
  ACK_TIMEOUT_MS: 3_000,
  SYNC_TIMEOUT_MS: 4_000,
  SYNC_MAX_READS: 2,
  SYNC_COALESCE_MS: 100,
  MAX_KNOWN_IDS: 50,
  RETRY_DELAY_MS: 500,
  WINDOW_CHECK_MS: 1_000,
  LEASE_TTL_MS: 8_000,
  LEASE_RENEW_MS: 2_000,
  SESSION_KEY: 'lemon_group_call_session',
  CONTROLLER_KEY: 'lemon_call_controller',
} as const
