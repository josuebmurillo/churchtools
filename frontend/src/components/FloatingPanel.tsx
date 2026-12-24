import type { ReactNode } from 'react'
import './FloatingPanel.css'

export type FloatingPanelProps = {
  isOpen: boolean
  title: string
  onClose: () => void
  children: ReactNode
  actions?: ReactNode
  size?: 'small' | 'medium' | 'large'
}

/**
 * FloatingPanel - Componente reutilizable para cardboards flotantes
 * Proporciona un overlay modal con contenido flexible y acciones
 */
const FloatingPanel = ({
  isOpen,
  title,
  onClose,
  children,
  actions,
  size = 'medium',
}: FloatingPanelProps) => {
  if (!isOpen) return null

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose()
    }
  }

  return (
    <div className="floating-panel__backdrop" onClick={handleBackdropClick}>
      <div className={`floating-panel floating-panel--${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="floating-panel__header">
          <h2 className="floating-panel__title">{title}</h2>
          <div className="floating-panel__actions">
            {actions}
            <button
              className="floating-panel__close"
              data-dialog-close
              onClick={onClose}
              aria-label="Cerrar"
              type="button"
            >
              ✕
            </button>
          </div>
        </div>
        <div className="floating-panel__content">
          {children}
        </div>
      </div>
    </div>
  )
}

export default FloatingPanel
