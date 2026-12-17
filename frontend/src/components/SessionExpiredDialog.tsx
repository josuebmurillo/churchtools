import { useState } from 'react'
import { buildUrl, getAuthUser, resetSessionExpired, setAuthToken } from '../services/api'

/** Pide la contraseña cuando la sesión vence, sin desmontar la vista: el ensayo o el formulario siguen ahí. */
const SessionExpiredDialog = ({ onClose, onLogout }: { onClose: () => void; onLogout: () => void }) => {
  const user = getAuthUser()
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!user) return onLogout()
    setBusy(true)
    setError('')
    try {
      const res = await fetch(buildUrl('security', '/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: user.username, password }),
      })
      if (!res.ok) throw new Error('Contraseña incorrecta.')
      const data = (await res.json()) as { access_token: string }
      setAuthToken(data.access_token)
      resetSessionExpired()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo entrar.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="session-expired-title">
      <form className="modal session-expired" onSubmit={submit}>
        <h2 id="session-expired-title">Tu sesión venció</h2>
        <p>Escribe tu contraseña para seguir donde estabas{user ? `, ${user.username}` : ''}.</p>
        <input
          type="password"
          autoFocus
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-label="Contraseña"
        />
        {error && <p className="form-error">{error}</p>}
        <div className="row-actions">
          <button type="submit" disabled={busy || !password}>
            {busy ? 'Entrando…' : 'Continuar'}
          </button>
          <button type="button" className="secondary" onClick={onLogout}>
            Cerrar sesión
          </button>
        </div>
      </form>
    </div>
  )
}

export default SessionExpiredDialog
