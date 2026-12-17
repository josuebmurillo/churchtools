import { useState, type FormEvent } from 'react'
import { buildUrl, setAuthToken, clearAuthToken, clearAuthUser, fetchCurrentUser, getAllowedVariants, setAuthUser, type AppVariant } from '../services/api'

type LoginPageProps = {
  onLogin: () => void
  variant: AppVariant
}

const variantCopy: Record<AppVariant, { title: string; subtitle: string }> = {
  admin: {
    title: 'Administración',
    subtitle: 'Gestiona ministerios, personas, calendario y métricas.',
  },
  music: {
    title: 'Música',
    subtitle: 'Prepara cultos, setlists y ensayos del equipo de alabanza.',
  },
}

const MIN_PASSWORD_LENGTH = 6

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
  if (/inactive|disabled/i.test(text)) return 'Tu cuenta está desactivada. Habla con un administrador.'
  if (/already|exists|registered/i.test(text)) return 'Ya existe una cuenta con ese correo.'
  if (res.status === 422) return 'Revisa los datos: el correo debe ser válido y la contraseña de al menos 6 caracteres.'
  if (res.status >= 500) return 'El servidor no respondió bien. Intenta de nuevo en un momento.'
  return text || fallback
}

const LoginPage = ({ onLogin, variant }: LoginPageProps) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const switchMode = (next: 'login' | 'signup') => {
    setMode(next)
    setError(null)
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
    if (!allowedVariants.includes(variant)) {
      throw new Error(`Tu usuario no tiene acceso al módulo de ${variantCopy[variant].title}.`)
    }
    onLogin()
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting) return
    if (mode === 'signup' && !name.trim()) {
      setError('Ingresa tu nombre.')
      return
    }
    if (!email.trim() || !password) {
      setError(mode === 'login' ? 'Ingresa tu correo o usuario y tu contraseña.' : 'Ingresa tu correo y una contraseña.')
      return
    }
    if (mode === 'signup' && password.length < MIN_PASSWORD_LENGTH) {
      setError(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`)
      return
    }
    setError(null)
    setSubmitting(true)
    try {
      const identifier = email.trim()
      if (mode === 'signup') {
        const res = await fetch(buildUrl('security', '/auth/register'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: identifier, email: identifier, password, person_id: null, active: true, name }),
        })
        if (!res.ok) {
          throw new Error(await readableError(res, 'No se pudo crear la cuenta.'))
        }
      }
      await completeLogin(identifier, mode === 'signup')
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

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-header">
          <span className="kicker">Módulo de {variantCopy[variant].title}</span>
          <h1>{mode === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}</h1>
          <p>{mode === 'login' ? variantCopy[variant].subtitle : 'Completa tus datos para crear tu cuenta.'}</p>
        </div>
        <div className="login-toggle" role="tablist" aria-label="Elegir acción">
          <button
            className={mode === 'login' ? 'action-button active' : 'action-button'}
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => switchMode('login')}
          >
            Ingresar
          </button>
          <button
            className={mode === 'signup' ? 'action-button active' : 'action-button'}
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            onClick={() => switchMode('signup')}
          >
            Registrarme
          </button>
        </div>
        <form className="form" onSubmit={handleSubmit} noValidate>
          {mode === 'signup' && (
            <label className="field">
              Nombre
              <input
                className="input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Tu nombre"
                autoComplete="name"
                required
              />
            </label>
          )}
          <label className="field">
            {mode === 'login' ? 'Correo o usuario' : 'Correo'}
            <input
              className="input"
              // En login se acepta también el nombre de usuario (p. ej. "admin"), así que no es type="email".
              type={mode === 'login' ? 'text' : 'email'}
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete={mode === 'login' ? 'username' : 'email'}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder={mode === 'login' ? 'correo@ejemplo.com' : 'correo@ejemplo.com'}
              required
            />
          </label>
          <label className="field">
            Contraseña
            <div className="login-password">
              <input
                className="input"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={mode === 'signup' ? MIN_PASSWORD_LENGTH : undefined}
                aria-describedby={mode === 'signup' ? 'login-password-hint' : undefined}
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
            {mode === 'signup' && (
              <small id="login-password-hint" className="field-hint">
                Mínimo {MIN_PASSWORD_LENGTH} caracteres.
              </small>
            )}
          </label>
          {error && (
            <div className="notice notice--error" role="alert">
              {error}
            </div>
          )}
          <button className="primary" type="submit" disabled={submitting} aria-busy={submitting}>
            {submitting
              ? mode === 'login'
                ? 'Entrando…'
                : 'Creando cuenta…'
              : mode === 'login'
                ? 'Entrar'
                : 'Crear cuenta'}
          </button>
        </form>
      </div>
    </div>
  )
}

export default LoginPage
