// Ventana para un formulario que solo se muestra cuando se va a usar (crear o editar algo).
// Se cierra con ✕, con Escape o tocando fuera.
import { useEffect, type ReactNode } from 'react'
import ModalPortal from './ModalPortal'

type FormDialogProps = {
  title: string
  hint?: string
  onClose: () => void
  wide?: boolean
  children: ReactNode
}

const FormDialog = ({ title, hint, onClose, wide = false, children }: FormDialogProps) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <ModalPortal>
      <div className="modal-backdrop" onClick={onClose}>
        <div
          className={`modal form-dialog ${wide ? 'modal--wide' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="modal-header">
            <div>
              <h3>{title}</h3>
              {hint && <p className="form-dialog__hint">{hint}</p>}
            </div>
            <button className="action-button ghost" type="button" onClick={onClose} aria-label="Cerrar">
              ✕
            </button>
          </div>
          {children}
        </div>
      </div>
    </ModalPortal>
  )
}

export default FormDialog
