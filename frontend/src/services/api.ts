const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api'

/** Vista a la que da acceso un rol. */
export type AppVariant = 'admin' | 'music' | 'volunteers'
/**
 * Cada build de la app (VITE_APP_VARIANT): administración, músicos y voluntarios son tres
 * frontends aparte, cada uno con su dirección (p. ej. admin.cdd, musicos.cdd y voluntarios.cdd).
 */
export type BuildVariant = AppVariant

export type AuthRole = {
  id: number
  name: string
  description?: string | null
}

export type AuthPermission = {
  id: number
  name: string
  description?: string | null
}

export type AuthUser = {
  id: number
  person_id?: number | null
  username: string
  email: string
  active: boolean
  roles: AuthRole[]
  permissions: AuthPermission[]
}

export const VIEW_OPTIONS: Array<{ variant: AppVariant; label: string }> = [
  { variant: 'admin', label: 'Administración' },
  { variant: 'music', label: 'Músicos' },
  { variant: 'volunteers', label: 'Voluntarios' },
]

// section: false = permiso que no abre una sección del menú (solo habilita acciones, p. ej. editar personas).
export const MODULE_PERMISSION_OPTIONS: Record<
  AppVariant,
  Array<{ key: string; permissionName: string; label: string; section?: boolean }>
> = {
  admin: [
    { key: 'resumen', permissionName: 'admin:resumen', label: 'Resumen' },
    { key: 'usuarios', permissionName: 'admin:usuarios', label: 'Usuarios' },
    { key: 'ministerios', permissionName: 'admin:ministerios', label: 'Ministerios' },
    { key: 'seguimiento', permissionName: 'admin:seguimiento', label: 'Seguimiento' },
    { key: 'consejerias', permissionName: 'admin:consejerias', label: 'Consejerías' },
    { key: 'calendario', permissionName: 'admin:calendario', label: 'Calendario' },
    { key: 'metricas', permissionName: 'admin:metricas', label: 'Métricas' },
    { key: 'mapa', permissionName: 'admin:mapa', label: 'Mapa' },
    { key: 'proveedores', permissionName: 'admin:proveedores', label: 'Proveedores' },
    { key: 'voluntarios', permissionName: 'admin:voluntarios', label: 'Turnos de voluntarios' },
    { key: 'personas', permissionName: 'admin:personas', label: 'Editar personas y grupos', section: false },
    { key: 'comunicados', permissionName: 'admin:comunicados', label: 'Publicar comunicados', section: false },
  ],
  music: [
    { key: 'general', permissionName: 'music:general', label: 'General' },
    { key: 'ensayo', permissionName: 'music:ensayo', label: 'Ensayo' },
    { key: 'setlist', permissionName: 'music:setlist', label: 'Setlist' },
    { key: 'canciones', permissionName: 'music:canciones', label: 'Canciones' },
    { key: 'disponibilidad', permissionName: 'music:disponibilidad', label: 'Disponibilidad' },
    { key: 'rol', permissionName: 'music:rol', label: 'Crear rol' },
  ],
  // Voluntarios solo tiene "Mi agenda", que no pide un permiso aparte.
  volunteers: [],
}

const normalizeRoleName = (roleName: string) =>
  roleName
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

/** App en la que corre este build. */
export const CURRENT_APP_VARIANT = (import.meta.env.VITE_APP_VARIANT || 'admin') as BuildVariant

/** Build que sirve cada vista: cada una tiene su propio frontend. */
export const buildForVariant = (variant: AppVariant): BuildVariant => variant

/**
 * ¿Puede entrar a este build quien tiene estas vistas? Cada rol abre su app; administración
 * también abre la de voluntarios, para ver lo mismo que ven ellos.
 */
export const canUseBuild = (allowed: AppVariant[], build: BuildVariant): boolean =>
  allowed.includes(build) || (build === 'volunteers' && allowed.includes('admin'))

const CONFIGURED_APP_URLS: Record<BuildVariant, string | undefined> = {
  admin: import.meta.env.VITE_ADMIN_APP_URL,
  music: import.meta.env.VITE_MUSIC_APP_URL,
  volunteers: import.meta.env.VITE_VOLUNTEERS_APP_URL,
}

/**
 * Dirección pública de cada app (VITE_ADMIN_APP_URL, VITE_MUSIC_APP_URL y VITE_VOLUNTEERS_APP_URL
 * al compilar). Para la app actual se usa la dirección con que se abrió; para las otras, la configurada.
 */
export const getAppBaseUrl = (variant: AppVariant): string => {
  const build = buildForVariant(variant)
  if (build === CURRENT_APP_VARIANT) return window.location.origin
  return (CONFIGURED_APP_URLS[build] || window.location.origin).replace(/\/+$/, '')
}

export const getRoleVariant = (roleName: string): AppVariant | null => {
  const normalized = normalizeRoleName(roleName)
  if (normalized === 'admin' || normalized === 'administracion') return 'admin'
  if (['music', 'musica', 'musicos', 'music_admin', 'musicos_admin', 'musica_admin'].includes(normalized)) return 'music'
  if (normalized === 'volunteers' || normalized === 'voluntarios' || normalized === 'voluntario') return 'volunteers'
  return null
}

/** Músico con permisos de administración: además de lo de un músico, crea el rol mensual. */
export const isMusicAdminRole = (roleName: string): boolean =>
  getRoleVariant(roleName) === 'music' && normalizeRoleName(roleName).endsWith('_admin')

export const buildUrl = (service: string, path: string) => `${API_BASE_URL}/${service}${path}`

// Token helpers
export function getAuthToken(): string | null {
  return localStorage.getItem('auth_token')
}
export function setAuthToken(token: string) {
  localStorage.setItem('auth_token', token)
}
export function clearAuthToken() {
  localStorage.removeItem('auth_token')
}

export function getAuthUser(): AuthUser | null {
  const raw = localStorage.getItem('auth_user')
  if (!raw) return null
  try {
    return JSON.parse(raw) as AuthUser
  } catch {
    return null
  }
}

export function setAuthUser(user: AuthUser) {
  localStorage.setItem('auth_user', JSON.stringify(user))
}

export function clearAuthUser() {
  localStorage.removeItem('auth_user')
}

/** Se emite cuando una petición con sesión recibe 401: la app pide la contraseña sin cerrar la vista. */
export const SESSION_EXPIRED_EVENT = 'church:session-expired'
let sessionExpiredNotified = false

export const notifySessionExpired = () => {
  if (sessionExpiredNotified) return
  sessionExpiredNotified = true
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
}

export const resetSessionExpired = () => {
  sessionExpiredNotified = false
}

/** fetch con el token de sesión; devuelve la respuesta tal cual (para quien maneja status y cuerpo). */
export const authFetch = async (url: string, options: RequestInit = {}): Promise<Response> => {
  const token = getAuthToken()
  const headers = new Headers(options.headers || {})
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  const response = await fetch(url, { ...options, headers })
  if (response.status === 401 && token) notifySessionExpired()
  return response
}

export type UploadProgress = { loaded: number; total: number }

export class UploadAbortedError extends Error {
  constructor() {
    super('Subida cancelada.')
    this.name = 'UploadAbortedError'
  }
}

/**
 * POST de un formulario con avance real de la subida (fetch no lo informa).
 * Devuelve el estado y el cuerpo de la respuesta; quien llama decide qué es un error.
 */
export const uploadWithProgress = (
  url: string,
  body: FormData,
  onProgress: (progress: UploadProgress) => void,
  signal?: AbortSignal,
): Promise<{ status: number; body: string }> =>
  new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', url)
    const token = getAuthToken()
    if (token) request.setRequestHeader('Authorization', `Bearer ${token}`)
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress({ loaded: event.loaded, total: event.total })
    }
    request.onload = () => {
      if (request.status === 401 && token) notifySessionExpired()
      resolve({ status: request.status, body: request.responseText })
    }
    request.onerror = () => reject(new Error('Se cortó la conexión mientras se subía el archivo. Revisa la red e intenta de nuevo.'))
    request.ontimeout = request.onerror
    request.onabort = () => reject(new UploadAbortedError())
    if (signal) {
      if (signal.aborted) {
        reject(new UploadAbortedError())
        return
      }
      signal.addEventListener('abort', () => request.abort(), { once: true })
    }
    request.send(body)
  })

/** Texto para la persona a partir del cuerpo de error del backend ({"detail": ...}). */
export const readableDetail = (raw: string, status: number): string => {
  try {
    const detail = (JSON.parse(raw) as { detail?: unknown }).detail
    if (typeof detail === 'string' && detail.trim()) return detail
    if (Array.isArray(detail)) return 'Revisa los datos: hay campos vacíos o con un formato no válido.'
  } catch {
    // No era JSON: se usa el texto tal cual.
  }
  if (raw.trim() && !raw.trim().startsWith('<')) return raw
  if (status >= 500) return 'El servidor tuvo un problema. Intenta de nuevo en un momento.'
  if (status === 403) return 'No tienes permiso para hacer esto.'
  if (status === 413) return 'El archivo es demasiado grande para el servidor.'
  if (status === 404) return 'No se encontró lo que buscas; quizá alguien lo eliminó.'
  return `No se pudo completar la acción (error ${status}).`
}

export const fetchJson = async <T,>(url: string, options: RequestInit = {}): Promise<T> => {
  const token = getAuthToken()
  const headers = new Headers(options.headers || {})
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  const response = await fetch(url, { ...options, headers })
  if (!response.ok) {
    const detail = await response.text()
    if (response.status === 401) {
      // No se borra nada: la app muestra "Tu sesión venció" y, al volver a entrar, todo sigue donde estaba.
      if (token) notifySessionExpired()
      throw new Error('Tu sesión venció. Vuelve a entrar para continuar.')
    }
    throw new Error(readableDetail(detail, response.status))
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

export const postJson = async <T,>(url: string, payload: T) =>
  fetchJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

export const fetchCurrentUser = () => fetchJson<AuthUser>(buildUrl('security', '/auth/me'))

export const getAllowedVariants = (roles: AuthRole[]): AppVariant[] => {
  const allowed = new Set<AppVariant>()
  roles.forEach((role) => {
    const variant = getRoleVariant(role.name)
    if (variant) {
      allowed.add(variant)
    }
  })
  return Array.from(allowed)
}

export const getAllowedSections = (variant: AppVariant, permissions: AuthPermission[]): string[] => {
  const granted = new Set(permissions.map((permission) => permission.name.trim().toLowerCase()))
  return MODULE_PERMISSION_OPTIONS[variant]
    .filter((option) => option.section !== false && granted.has(option.permissionName))
    .map((option) => option.key)
}
