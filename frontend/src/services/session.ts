// Mantiene viva la sesión mientras la persona usa la app y avisa cuando vence.
//
// El token dura 60 minutos. Si hubo actividad reciente (teclado, mouse, toque) o hay audio sonando
// (un ensayo largo sin tocar la pantalla), se pide uno nuevo antes de que venza. Si vence de todos
// modos, se emite SESSION_EXPIRED_EVENT y la app muestra un diálogo para volver a entrar sin
// desmontar lo que estaba abierto.
import { buildUrl, getAuthToken, notifySessionExpired, setAuthToken } from './api'

export { SESSION_EXPIRED_EVENT, notifySessionExpired, resetSessionExpired } from './api'

const REFRESH_BEFORE_MS = 15 * 60 * 1000
const ACTIVE_WINDOW_MS = 10 * 60 * 1000
const CHECK_EVERY_MS = 60 * 1000

/** Momento (ms) en que vence el token, leído del JWT; null si no se puede leer. */
export const tokenExpiresAt = (token: string | null): number | null => {
  if (!token) return null
  const part = token.split('.')[1]
  if (!part) return null
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
    const payload = JSON.parse(atob(padded)) as { exp?: number }
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

/** ¿Conviene renovar ya? Solo si hubo uso reciente y al token le queda poco. */
export const shouldRefresh = (expiresAt: number | null, lastActivity: number, now: number): boolean => {
  if (expiresAt === null || expiresAt <= now) return false
  if (now - lastActivity > ACTIVE_WINDOW_MS) return false
  return expiresAt - now <= REFRESH_BEFORE_MS
}

let refreshing: Promise<boolean> | null = null

export const refreshSession = (): Promise<boolean> => {
  if (refreshing) return refreshing
  const token = getAuthToken()
  if (!token) return Promise.resolve(false)
  refreshing = fetch(buildUrl('security', '/auth/refresh'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  })
    .then(async (res) => {
      if (!res.ok) return false
      const data = (await res.json()) as { access_token?: string }
      if (!data.access_token) return false
      setAuthToken(data.access_token)
      return true
    })
    .catch(() => false)
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

const isMediaPlaying = () =>
  Array.from(document.querySelectorAll('audio, video')).some((el) => !(el as HTMLMediaElement).paused)

/** Arranca la renovación automática. Devuelve la función que la detiene. */
export const startSessionKeeper = (): (() => void) => {
  let lastActivity = Date.now()
  const markActive = () => {
    lastActivity = Date.now()
  }
  const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const
  events.forEach((name) => window.addEventListener(name, markActive, { passive: true }))

  const tick = () => {
    // El reproductor de multipistas usa Web Audio; también cuenta como uso si suena algo.
    if (isMediaPlaying() || (window as unknown as { __churchAudioPlaying?: boolean }).__churchAudioPlaying) {
      markActive()
    }
    const expiresAt = tokenExpiresAt(getAuthToken())
    const now = Date.now()
    if (expiresAt !== null && expiresAt <= now) {
      notifySessionExpired()
      return
    }
    if (shouldRefresh(expiresAt, lastActivity, now)) {
      void refreshSession()
    }
  }
  const timer = window.setInterval(tick, CHECK_EVERY_MS)
  const onVisible = () => {
    if (document.visibilityState === 'visible') tick()
  }
  document.addEventListener('visibilitychange', onVisible)

  return () => {
    window.clearInterval(timer)
    events.forEach((name) => window.removeEventListener(name, markActive))
    document.removeEventListener('visibilitychange', onVisible)
  }
}
