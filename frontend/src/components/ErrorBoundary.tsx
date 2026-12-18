import { Component, type ErrorInfo, type ReactNode } from 'react'

type ErrorBoundaryProps = {
  children: ReactNode
  /**
   * "app" (por defecto) reemplaza toda la pantalla; "section" muestra el aviso dentro de la
   * sección y deja el menú lateral usable para ir a otra parte.
   */
  scope?: 'app' | 'section'
  /** Al cambiar (por ejemplo, la sección activa) se olvida el error y se vuelve a intentar. */
  resetKey?: unknown
}

type ErrorBoundaryState = {
  hasError: boolean
  resetKey?: unknown
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, resetKey: this.props.resetKey }

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true }
  }

  static getDerivedStateFromProps(props: ErrorBoundaryProps, state: ErrorBoundaryState): Partial<ErrorBoundaryState> | null {
    if (props.resetKey !== state.resetKey) {
      return { hasError: false, resetKey: props.resetKey }
    }
    return null
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('UI error:', error, info.componentStack)
  }

  private retry = () => this.setState({ hasError: false })

  render() {
    if (!this.state.hasError) return this.props.children

    const message = (
      <div className="error-fallback" role="alert">
        <div className="error-fallback__icon" aria-hidden="true">!</div>
        <div className="error-fallback__body">
          <h3>Algo falló al mostrar esta sección</h3>
          <p>
            Lo que ya estaba guardado no se perdió. Prueba de nuevo; si vuelve a pasar, recarga la página o
            avísale a un administrador.
          </p>
          <div className="error-fallback__actions">
            <button type="button" className="error-fallback__retry" onClick={this.retry}>
              Reintentar
            </button>
            <button type="button" className="error-fallback__reload" onClick={() => window.location.reload()}>
              Recargar página
            </button>
          </div>
        </div>
      </div>
    )

    if (this.props.scope === 'section') return message

    return (
      <div className="app app--single">
        <main className="main">{message}</main>
      </div>
    )
  }
}

export default ErrorBoundary
