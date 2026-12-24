import React, { useCallback, useEffect, useState, Suspense } from 'react'
import ErrorBoundary from './components/ErrorBoundary'
import './App.css'
import './styles/ui.css'
import ConfirmHost from './components/ConfirmHost'
import { startDialogFocus } from './utils/dialogFocus'
import LoginPage from './pages/LoginPage'
import { withQueryClientProvider } from './utils/withQueryClientProvider'
import SessionExpiredDialog from './components/SessionExpiredDialog'
import { SESSION_EXPIRED_EVENT, resetSessionExpired, startSessionKeeper } from './services/session'
import {
  canUseBuild,
  clearAuthToken,
  clearAuthUser,
  fetchCurrentUser,
  getAllowedVariants,
  setAuthUser,
  type BuildVariant,
} from './services/api'
// Cada app descarga solo su propio código.
const LazyAdminApp = React.lazy(() => import('./pages/AdminApp'))
const LazyVolunteerApp = React.lazy(() => import('./pages/VolunteerApp'))
const LazyMusicApp = React.lazy(() => import('./pages/MusicApp'))

const APP_VARIANT = (import.meta.env.VITE_APP_VARIANT || 'admin') as BuildVariant

const MusicAppWithProvider = withQueryClientProvider((props: { onLogout: () => void }) => (
  <LazyMusicApp {...props} />
))

const App = () => {
  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    return localStorage.getItem('auth') === 'true'
  })
  // Arranca en "validando" si hay sesión guardada; así el efecto no cambia el estado al iniciar.
  const [isCheckingAccess, setIsCheckingAccess] = useState(() => localStorage.getItem('auth') === 'true')
  const [sessionExpired, setSessionExpired] = useState(false)

  // Al entrar o salir se olvida cualquier "sesión vencida" anterior: un token viejo guardado (de ayer)
  // da 401 al abrir la app y no debe mostrar el aviso después de iniciar sesión de nuevo.
  const clearExpiredNotice = useCallback(() => {
    setSessionExpired(false)
    resetSessionExpired()
  }, [])

  const handleLogin = () => {
    clearExpiredNotice()
    localStorage.setItem('auth', 'true')
    setIsCheckingAccess(true)
    setIsAuthenticated(true)
  }

  const handleLogout = useCallback(() => {
    clearExpiredNotice()
    localStorage.removeItem('auth')
    localStorage.removeItem('appVariant')
    clearAuthToken()
    clearAuthUser()
    setIsAuthenticated(false)
  }, [clearExpiredNotice])

  useEffect(() => {
    if (!isAuthenticated) return
    let isMounted = true
    fetchCurrentUser()
      .then((user) => {
        if (!isMounted) return
        setAuthUser(user)
        const allowedVariants = getAllowedVariants(user.roles)
        if (allowedVariants.length === 0) {
          handleLogout()
          return
        }
        if (!canUseBuild(allowedVariants, APP_VARIANT)) {
          handleLogout()
        }
      })
      .catch(() => {
        if (!isMounted) return
        handleLogout()
      })
      .finally(() => {
        if (isMounted) setIsCheckingAccess(false)
      })
    return () => {
      isMounted = false
    }
  }, [isAuthenticated, handleLogout])

  useEffect(() => {
    if (!isAuthenticated) return
    const onExpired = () => setSessionExpired(true)
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired)
    const stopKeeper = startSessionKeeper()
    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired)
      stopKeeper()
    }
  }, [isAuthenticated])

  useEffect(() => startDialogFocus(), [])

  if (!isAuthenticated) {
    return <LoginPage onLogin={handleLogin} variant={APP_VARIANT} />
  }

  if (isCheckingAccess) {
    return <div className="loading">Validando acceso...</div>
  }

  return (
    <ErrorBoundary>
      <Suspense fallback={<div className="loading">Cargando…</div>}>
        {APP_VARIANT === 'music' && <MusicAppWithProvider onLogout={handleLogout} />}
        {APP_VARIANT === 'volunteers' && <LazyVolunteerApp onLogout={handleLogout} />}
        {APP_VARIANT === 'admin' && <LazyAdminApp onLogout={handleLogout} />}
      </Suspense>
      <ConfirmHost />
      {sessionExpired && (
        <SessionExpiredDialog onClose={() => setSessionExpired(false)} onLogout={handleLogout} />
      )}
    </ErrorBoundary>
  )
}

export default App
