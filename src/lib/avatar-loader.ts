import { useEffect, useState } from 'react'
import { api } from '@/infrastructure/api/client'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { acquireAvatar } from './avatar-cache'

function avatarResource(src?: string | null) {
  const match = src?.match(/\/files\/(avatars|group-avatars)\/[^/?#]+\/[^/?#]+(?=$|[?#])/)
  return match ? { path: match[0], private: match[1] === 'group-avatars' } : null
}

export function isGroupAvatarUrl(src?: string | null): boolean {
  return avatarResource(src)?.private ?? false
}

export function useAvatarSrc(src?: string | null): string | null {
  const resource = avatarResource(src)
  const accessToken = useAuthStore((state) => state.accessToken)
  const generation = useAuthStore((state) => state.generation)
  const scope = !accessToken ? null : resource?.private ? accessToken : generation
  const path = resource?.path
  const isPrivate = resource?.private ?? false
  const [loaded, setLoaded] = useState<{
    src: string
    scope: string | number
    url: string | null
  } | null>(null)

  useEffect(() => {
    if (!src || !path || scope === null) return
    let active = true
    const lease = acquireAvatar(
      src,
      async (signal) => {
        const response = await api.get<Blob>(path, {
          responseType: 'blob',
          // These GETs have no body; omit the API instance's JSON content type to
          // avoid an unnecessary CORS preflight at the redirected storage origin.
          headers: { 'Content-Type': undefined },
          // The backend authenticates group avatars with the bearer token. Do not
          // carry API cookies across its redirect to the external R2 origin.
          withCredentials: false,
          signal,
        })
        return response.data
      },
      !isPrivate,
    )
    void lease.promise.then((url) => {
      if (active) setLoaded({ src, scope, url })
    })
    return () => {
      active = false
      lease.release()
    }
  }, [src, path, isPrivate, scope])

  if (!src) return null
  // Legacy external URLs and local upload previews keep their native image loading.
  if (!resource) return src
  if (scope === null || loaded?.src !== src || loaded.scope !== scope) return null
  // Older BE deployments or an unavailable content endpoint can still render public images.
  return loaded.url ?? (isPrivate ? null : src)
}
