import { useEffect, useState, type FormEvent } from 'react'
import {
  buildUrl,
  setAuthToken,
  clearAuthToken,
  clearAuthUser,
  fetchCurrentUser,
  getAllowedVariants,
  getAppBaseUrl,
  getRoleVariant,
  setAuthUser,
  buildForVariant,
  canUseBuild,
  type AppVariant,
  type BuildVariant,
} from '../services/api'

type LoginPageProps = {
  onLogin: () => void
  variant: BuildVariant
}

/**
 * login:  correo/usuario y contraseña.
 * invite: crear cuenta con un código de invitación (el enlace trae ?invitacion=CODIGO).
 * setup:  instalación nueva sin cuentas; la primera queda como administradora.
 */
type Mode = 'login' | 'invite' | 'setup'

type InvitationInfo = { email: string | null; roles: string[]; expires_at: string }

const variantCopy: Record<BuildVariant, { title: string; subtitle: string }> = {
  admin: {
    title: 'Administración',
    subtitle: 'Gestiona ministerios, personas, calendario y turnos.',
  },
  music: {
    title: 'Música',
    subtitle: 'Prepara cultos, setlists y ensayos del equipo de alabanza.',
  },
  volunteers: {
    title: 'Voluntarios',
    subtitle: 'Tus turnos, reuniones y eventos de tus equipos.',
  },
}

/** "Administración" o "Música o Voluntarios": las apps a las que sí puede entrar la cuenta. */
const appTitles = (variants: AppVariant[]) =>
  [...new Set(variants.map((item) => variantCopy[buildForVariant(item)].title))].join(' o ')

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administración',
  music: 'Música',
  music_admin: 'Música (admin)',
  volunteers: 'Voluntarios',
}

const MIN_PASSWORD_LENGTH = 8
const INVITATION_PARAM = 'invitacion'

/** Convierte la respuesta de error del backend en un mensaje para la persona. */
const readableError = async (res: Response, fallback: string): Promise<string> => {
  const raw = await res.text()
  let detail: unknown = raw
  try {
    detail = (JSON.parse(raw) as { detail?: unknown }).detail ?? raw
  } catch {
    // texto plano
  }
  const text = typeof detail === 'string' ? detail : ''
  if (res.status === 401 || /invalid credentials/i.test(text)) return 'Correo/usuario o contraseña incorrectos.'
  if (/inactive|disabled|desactivada/i.test(text)) return 'Tu cuenta está desactivada. Habla con un administrador.'
  if (/already|exists|registered|ya existe|ya está en uso/i.test(text)) return 'Ya existe una cuenta con ese correo.'
  if (res.status === 422) return 'Revisa los datos: el correo debe ser válido y la contraseña de al menos 8 caracteres.'
  if (res.status >= 500) return 'El servidor no respondió bien. Intenta de nuevo en un momento.'
  return text || fallback
}

const readInvitationFromUrl = () => new URLSearchParams(window.location.search).get(INVITATION_PARAM)?.trim() ?? ''

const removeInvitationFromUrl = () => {
  const url = new URL(window.location.href)
  if (!url.searchParams.has(INVITATION_PARAM)) return
  url.searchParams.delete(INVITATION_PARAM)
  window.history.replaceState(null, '', url.pathname + url.search + url.hash)
}

const formatExpiry = (value: string) => {
  const date = new Date(`${value}Z`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' })
}

const LoginPage = ({ onLogin, variant }: LoginPageProps) => {
  const [mode, setMode] = useState<Mode>(() => (readInvitationFromUrl() ? 'invite' : 'login'))
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // App a la que sí puede entrar la cuenta, cuando abrió otra: se ofrece el enlace.
  const [rightAppUrl, setRightAppUrl] = useState<string | null>(null)
  const [invitationCode, setInvitationCode] = useState(readInvitationFromUrl)
  const [invitation, setInvitation] = useState<InvitationInfo | null>(null)
  const [checkingInvitation, setCheckingInvitation] = useState(false)

  // Instalación nueva: sin cuentas todavía, se ofrece crear la primera (administradora).
  useEffect(() => {
    let cancelled = false
    fetch(buildUrl('security', '/auth/setup-status'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { needs_setup?: boolean } | null) => {
        if (!cancelled && data?.needs_setup) setMode('setup')
      })
      .catch(() => {
        // Sin conexión: se queda en "Iniciar sesión" y el error aparece al intentar entrar.
      })
    return () => {
      cancelled = true
    }
  }, [])

  const checkInvitation = async (code: string) => {
    const trimmed = code.trim()
    if (!trimmed) {
      setError('Pega el código o el enlace de tu invitación.')
      return
    }
    // Se acepta el enlace completo o solo el código.
    let value = trimmed
    try {
      value = new URL(trimmed).searchParams.get(INVITATION_PARAM) ?? trimmed
    } catch {
      // no es un enlace
    }
    setCheckingInvitation(true)
    setError(null)
    try {
      const res = await fetch(buildUrl('security', `/auth/invitations/${encodeURIComponent(value)}`))
      if (!res.ok) {
        setInvitation(null)
        setError(
          res.status === 404
            ? 'Esa invitación no existe. Revisa que el código esté completo.'
            : res.status === 410
              ? 'Esa invitación ya se usó, venció o fue anulada. Pide una nueva a un administrador.'
              : await readableError(res, 'No se pudo revisar la invitación.')
        )
        return
      }
      const info = (await res.json()) as InvitationInfo
      setInvitationCode(value)
      setInvitation(info)
      if (info.email) setEmail(info.email)
    } catch {
      setError('No hay conexión con el servidor. Revisa tu red e intenta de nuevo.')
    } finally {
      setCheckingInvitation(false)
    }
  }

  // Si se llegó por el enlace, se valida apenas se abre la página.
  useEffect(() => {
    const fromUrl = readInvitationFromUrl()
    if (fromUrl) void checkInvitation(fromUrl)
  }, []) // solo al abrir la página

  const switchMode = (next: Mode) => {
    setMode(next)
    setRightAppUrl(null)
    setError(null)
    setPassword('')
    if (next === 'login') {
      setInvitation(null)
      removeInvitationFromUrl()
    }
  }

  const completeLogin = async (identifier: string, afterSignup: boolean) => {
    const res = await fetch(buildUrl('security', '/auth/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    })
    if (!res.ok) {
      throw new Error(
        afterSignup ? 'Tu cuenta se creó, pero no se pudo iniciar sesión.' : await readableError(res, 'No se pudo iniciar sesión.')
      )
    }
    const data = await res.json()
    setAuthToken(data.access_token)
    const me = await fetchCurrentUser()
    setAuthUser(me)
    const allowedVariants = getAllowedVariants(me.roles)
    if (allowedVariants.length === 0) {
      throw new Error(
        afterSignup
          ? 'Tu cuenta se creó. Un administrador debe darte acceso a un módulo antes de entrar.'
          : 'Tu usuario no tiene acceso a ningún módulo. Pide permisos a un administrador.'
      )
    }
    if (!canUseBuild(allowedVariants, variant)) {
      setRightAppUrl(`${getAppBaseUrl(allowedVariants[0])}/`)
      throw new Error(
        afterSignup
          ? `Tu cuenta se creó, pero es para otro módulo. Entra desde la aplicación de ${appTitles(allowedVariants)}.`
          : `Tu usuario no tiene acceso al módulo de ${variantCopy[variant].title}. Entra desde la aplicación de ${appTitles(allowedVariants)}.`
      )
    }
    removeInvitationFromUrl()
    onLogin()
  }

  const creatingAccount = mode !== 'login'

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting) return
    if (mode === 'invite' && !invitation) {
      await checkInvitation(invitationCode)
      return
    }
    if (!email.trim() || !password) {
      setError(creatingAccount ? 'Ingresa tu correo y una contraseña.' : 'Ingresa tu correo o usuario y tu contraseña.')
      return
    }
    if (creatingAccount && password.length < MIN_PASSWORD_LENGTH) {
      setError(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`)
      return
    }
    setError(null)
    setRightAppUrl(null)
    setSubmitting(true)
    try {
      const identifier = email.trim()
      if (creatingAccount) {
        const res = await fetch(buildUrl('security', '/auth/register'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: identifier,
            email: identifier,
            password,
            invitation_code: mode === 'invite' ? invitationCode : null,
          }),
        })
        if (!res.ok) {
          throw new Error(await readableError(res, 'No se pudo crear la cuenta.'))
        }
      }
      await completeLogin(identifier, creatingAccount)
    } catch (err) {
      clearAuthToken()
      clearAuthUser()
      setError(
        err instanceof TypeError
          ? 'No hay conexión con el servidor. Revisa tu red e intenta de nuevo.'
          : err instanceof Error && err.message
            ? err.message
            : 'Error de autenticación.'
      )
    } finally {
      setSubmitting(false)
    }
  }

  const heading =
    mode === 'login' ? 'Iniciar sesión' : mode === 'setup' ? 'Crear la cuenta de administración' : 'Crear tu cuenta'
  const intro =
    mode === 'login'
      ? variantCopy[variant].subtitle
      : mode === 'setup'
        ? 'Es la primera vez que se abre la plataforma. Esta cuenta podrá invitar al resto del equipo.'
        : invitation
          ? 'Tu invitación es válida. Elige tu contraseña para terminar.'
          : 'Pega el código o el enlace que te envió un administrador.'

  const showCredentials = mode !== 'invite' || Boolean(invitation)

  // Invitación para la otra app (p. ej. solo Música abierta en Administración): se ofrece el enlace correcto.
  const invitationVariants = (invitation?.roles ?? [])
    .map((role) => getRoleVariant(role))
    .filter((item): item is AppVariant => Boolean(item))
  const otherAppUrl =
    invitation && invitationVariants.length > 0 && !canUseBuild(invitationVariants, variant)
      ? `${getAppBaseUrl(invitationVariants[0])}/?${INVITATION_PARAM}=${encodeURIComponent(invitationCode)}`
      : ''

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-header">
          <span className="kicker">Módulo de {variantCopy[variant].title}</span>
          <h1>{heading}</h1>
          <p>{intro}</p>
        </div>

        <form className="form" onSubmit={handleSubmit} noValidate>
          {mode === 'invite' && !invitation && (
            <label className="field">
              Código o enlace de invitación
              <input
                className="input"
                value={invitationCode}
                onChange={(event) => setInvitationCode(event.target.value)}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="Pega aquí el código"
                required
              />
            </label>
          )}

          {mode === 'invite' && invitation && (
            <div className="login-invitation" aria-live="polite">
              <strong>Invitación para {invitation.roles.length
                ? invitation.roles.map((role) => ROLE_LABELS[role] ?? role).join(' y ')
                : 'la plataforma'}</strong>
              <span>Vence el {formatExpiry(invitation.expires_at)}</span>
              {otherAppUrl && (
                <span className="login-invitation__warn">
                  Esta invitación es para la app de {variantCopy[buildForVariant(invitationVariants[0])].title}.{' '}
                  <a href={otherAppUrl}>Abrirla allí</a>
                </span>
              )}
            </div>
          )}

          {showCredentials && (
            <>
              <label className="field">
                {creatingAccount ? 'Correo' : 'Correo o usuario'}
                <input
                  className="input"
                  // En login se acepta también el nombre de usuario (p. ej. "admin"), así que no es type="email".
                  type={creatingAccount ? 'email' : 'text'}
                  inputMode="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete={creatingAccount ? 'email' : 'username'}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="correo@ejemplo.com"
                  // Si la invitación es para un correo concreto, no se puede cambiar.
                  readOnly={mode === 'invite' && Boolean(invitation?.email)}
                  required
                />
                {mode === 'invite' && invitation?.email && (
                  <small className="field-hint">La invitación es para este correo.</small>
                )}
              </label>
              <label className="field">
                {creatingAccount ? 'Elige una contraseña' : 'Contraseña'}
                <div className="login-password">
                  <input
                    className="input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={creatingAccount ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    minLength={creatingAccount ? MIN_PASSWORD_LENGTH : undefined}
                    aria-describedby={creatingAccount ? 'login-password-hint' : undefined}
                    required
                  />
                  <button
                    type="button"
                    className="login-password__toggle"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? 'Ocultar' : 'Mostrar'}
                  </button>
                </div>
                {creatingAccount && (
                  <small id="login-password-hint" className="field-hint">
                    Mínimo {MIN_PASSWORD_LENGTH} caracteres.
                  </small>
                )}
              </label>
            </>
          )}

          {error && (
            <div className="notice notice--error" role="alert">
              {error}
              {rightAppUrl && (
                <>
                  {' '}
                  <a href={rightAppUrl}>Abrir esa aplicación</a>
                </>
              )}
            </div>
          )}

          <button className="primary" type="submit" disabled={submitting || checkingInvitation} aria-busy={submitting}>
            {mode === 'invite' && !invitation
              ? checkingInvitation
                ? 'Revisando…'
                : 'Continuar'
              : submitting
                ? creatingAccount
                  ? 'Creando cuenta…'
                  : 'Entrando…'
                : creatingAccount
                  ? 'Crear cuenta y entrar'
                  : 'Entrar'}
          </button>
        </form>

        {mode !== 'setup' && (
          <p className="login-footer">
            {mode === 'login' ? (
              <>
                ¿Te invitaron?{' '}
                <button type="button" className="link-button" onClick={() => switchMode('invite')}>
                  Usar mi invitación
                </button>
              </>
            ) : (
              <>
                ¿Ya tienes cuenta?{' '}
                <button type="button" className="link-button" onClick={() => switchMode('login')}>
                  Iniciar sesión
                </button>
              </>
            )}
          </p>
        )}
        {mode === 'login' && (
          <p className="login-footer login-footer--muted">
            Las cuentas las crea un administrador o se crean con una invitación.
          </p>
        )}
      </div>
    </div>
  )
}

export default LoginPage
