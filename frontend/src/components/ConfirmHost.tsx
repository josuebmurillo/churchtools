import { useEffect, useSyncExternalStore } from 'react'
import ModalPortal from './ModalPortal'
import { answerConfirm, pendingConfirm, subscribeConfirm } from '../utils/confirm'

/** Muestra las preguntas de confirmAction(). Va una sola vez, en App. */
const ConfirmHost = () => {
  const request = useSyncExternalStore(subscribeConfirm, pendingConfirm)

  useEffect(() => {
    if (!request) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // Antes que la ventana de atrás, que también se cierra con Escape.
      event.stopImmediatePropagation()
      answerConfirm(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [request])

  if (!request) return null
  return (
    <ModalPortal>
      <div className="modal-backdrop modal-backdrop--top" onClick={() => answerConfirm(false)}>
        <div
          className="modal confirm-dialog"
          role="alertdialog"
          aria-modal="true"
          aria-label="Confirmar"
          onClick={(event) => event.stopPropagation()}
        >
          <p>{request.message}</p>
          <div className="row-actions">
            <button className="action-button ghost" type="button" onClick={() => answerConfirm(false)}>
              Cancelar
            </button>
            <button className="action-button danger" type="button" onClick={() => answerConfirm(true)}>
              {request.action}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  )
}

export default ConfirmHost
