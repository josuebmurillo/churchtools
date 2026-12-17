const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api'

export type AppVariant = 'admin' | 'music'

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
]

export const MODULE_PERMISSION_OPTIONS: Record<AppVariant, Array<{ key: string; permissionName: string; label: string }>> = {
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
  ],
  music: [
    { key: 'general', permissionName: 'music:general', label: 'General' },
    { key: 'ensayo', permissionName: 'music:ensayo', label: 'Ensayo' },
    { key: 'setlist', permissionName: 'music:setlist', label: 'Setlist' },
    { key: 'canciones', permissionName: 'music:canciones', label: 'Canciones' },
  ],
}

const normalizeRoleName = (roleName: string) =>
  roleName
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

/** App en la que corre este build (admin o music). */
export const CURRENT_APP_VARIANT = (import.meta.env.VITE_APP_VARIANT || 'admin') as AppVariant

/**
 * Dirección pública de cada app (VITE_ADMIN_APP_URL / VITE_MUSIC_APP_URL al compilar).
 * Para la app actual se usa la dirección con que se abrió; para la otra, la configurada.
 */
export const getAppBaseUrl = (variant: AppVariant): string => {
  if (variant === CURRENT_APP_VARIANT) return window.location.origin
  const configured = variant === 'music' ? import.meta.env.VITE_MUSIC_APP_URL : import.meta.env.VITE_ADMIN_APP_URL
  return (configured || window.location.origin).replace(/\/+$/, '')
}

export const getRoleVariant = (roleName: string): AppVariant | null => {
  const normalized = normalizeRoleName(roleName)
  if (normalized === 'admin' || normalized === 'administracion') return 'admin'
  if (normalized === 'music' || normalized === 'musica' || normalized === 'musicos') return 'music'
  return null
}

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

/** fetch con el token de sesión; devuelve la respuesta tal cual (para quien maneja status y cuerpo). */
export const authFetch = (url: string, options: RequestInit = {}): Promise<Response> => {
  const token = getAuthToken()
  const headers = new Headers(options.headers || {})
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  return fetch(url, { ...options, headers })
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
      clearAuthToken()
      clearAuthUser()
      localStorage.removeItem('auth')
      throw new Error('Sesion expirada. Inicia sesion nuevamente.')
    }
    throw new Error(detail || `HTTP ${response.status}`)
  }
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
    .filter((option) => granted.has(option.permissionName))
    .map((option) => option.key)
}
