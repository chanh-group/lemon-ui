import {
  AVATAR_CACHE_MAX_ENTRIES,
  AVATAR_CACHE_MAX_IDLE_BYTES,
  AVATAR_CACHE_IDLE_TTL_MS,
} from '@/config/constants'

type AvatarState =
  | { kind: 'pending'; promise: Promise<string | null> }
  | { kind: 'ready'; url: string; bytes: number; expiresAt: number | null }
interface AvatarEntry {
  state: AvatarState
  users: number
  retain: boolean
  controller: AbortController
  timer?: ReturnType<typeof setTimeout>
}
export interface AvatarLease {
  promise: Promise<string | null>
  release: () => void
}
const entries = new Map<string, AvatarEntry>()

function evict(key: string, entry: AvatarEntry): void {
  if (entries.get(key) !== entry) return
  entries.delete(key)
  clearTimeout(entry.timer)
  entry.controller.abort()
  if (entry.state.kind === 'ready') URL.revokeObjectURL(entry.state.url)
}
function pruneIdle(): void {
  let idleBytes = [...entries.values()].reduce(
    (total, entry) =>
      total + (entry.users === 0 && entry.state.kind === 'ready' ? entry.state.bytes : 0),
    0,
  )
  for (const [key, entry] of entries) {
    if (entries.size <= AVATAR_CACHE_MAX_ENTRIES && idleBytes <= AVATAR_CACHE_MAX_IDLE_BYTES) break
    if (entry.users || entry.state.kind !== 'ready') continue
    idleBytes -= entry.state.bytes
    evict(key, entry)
  }
}
function release(key: string, entry: AvatarEntry): void {
  if (entries.get(key) !== entry || --entry.users > 0) return
  if (!entry.retain || entry.state.kind === 'pending') {
    evict(key, entry)
    return
  }
  entry.state.expiresAt = Date.now() + AVATAR_CACHE_IDLE_TTL_MS
  entry.timer = setTimeout(() => evict(key, entry), AVATAR_CACHE_IDLE_TTL_MS)
  // Idle entries are kept in least recently used order, without evicting visible images.
  entries.delete(key)
  entries.set(key, entry)
  pruneIdle()
}

/** Each consumer owns a lease so old cleanup cannot release a new session's entry. */
export function acquireAvatar(
  key: string,
  load: (signal: AbortSignal) => Promise<Blob>,
  retain = false,
): AvatarLease {
  let entry = entries.get(key)
  if (
    entry?.state.kind === 'ready' &&
    entry.state.expiresAt !== null &&
    entry.state.expiresAt <= Date.now()
  ) {
    evict(key, entry)
    entry = undefined
  }
  if (entry) {
    clearTimeout(entry.timer)
    entry.users++
    if (entry.state.kind === 'ready') entry.state.expiresAt = null
  } else {
    entry = {
      state: { kind: 'pending', promise: Promise.resolve(null) },
      users: 1,
      retain,
      controller: new AbortController(),
    }
    entries.set(key, entry)
    const owned = entry
    owned.state = {
      kind: 'pending',
      promise: (async () => {
        try {
          const blob = await load(owned.controller.signal)
          if (entries.get(key) !== owned || owned.users === 0) return null
          if (!(blob instanceof Blob) || !blob.size || typeof URL.createObjectURL !== 'function') {
            evict(key, owned)
            return null
          }
          const url = URL.createObjectURL(blob)
          owned.state = { kind: 'ready', url, bytes: blob.size, expiresAt: null }
          return url
        } catch {
          evict(key, owned)
          return null
        }
      })(),
    }
  }
  const owned = entry
  let released = false
  return {
    promise: owned.state.kind === 'ready' ? Promise.resolve(owned.state.url) : owned.state.promise,
    release: () => {
      if (released) return
      released = true
      release(key, owned)
    },
  }
}

export function clearAvatarCache(privateOnly = false): void {
  for (const [key, entry] of entries) {
    if (!privateOnly || !entry.retain) evict(key, entry)
  }
}
