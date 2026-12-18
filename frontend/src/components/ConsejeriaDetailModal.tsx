import type { Consejeria } from '../types'
import FloatingPanel from './FloatingPanel'
import { estadoLabel, formatConsejeriaDate } from '../utils/consejeria'

type ConsejeriaDetailModalProps = {
  isOpen: boolean
  consejeria: Consejeria | null
  solicitanteName: string
  consejeroName: string
  onClose: () => void
  onEdit: (id: number) => void
  onClose_Action: (id: number) => void
}

const ConsejeriaDetailModal = ({
  isOpen,
  consejeria,
  solicitanteName,
  consejeroName,
  onClose,
  onEdit,
  onClose_Action,
}: ConsejeriaDetailModalProps) => {
  if (!consejeria) return null

  const getEstadoColor = (estado: string | null | undefined) => {
    switch (estado?.toLowerCase()) {
      case 'abierta':
        return '#f59e0b'
      case 'en_proceso':
        return '#3b82f6'
      case 'cerrada':
        return '#10b981'
      default:
        return '#6b7280'
    }
  }

  const panelActions = (
    <div style={{ display: 'flex', gap: '8px' }}>
      {consejeria.estado?.toLowerCase() !== 'cerrada' && (
        <>
          <button
            className="action-button"
            onClick={() => onEdit(consejeria.id)}
            type="button"
          >
            Editar
          </button>
          <button
            className="action-button"
            onClick={() => onClose_Action(consejeria.id)}
            type="button"
          >
            Cerrar
          </button>
        </>
      )}
    </div>
  )

  return (
    <FloatingPanel
      isOpen={isOpen}
      title={`Consejería #${consejeria.id}`}
      onClose={onClose}
      actions={panelActions}
      size="medium"
    >
      <div className="consejeria-detail">
        <div style={{ marginBottom: '20px' }}>
          <div
            style={{
              display: 'inline-block',
              padding: '6px 12px',
              backgroundColor: getEstadoColor(consejeria.estado),
              color: 'white',
              borderRadius: '20px',
              fontSize: '12px',
              fontWeight: '500',
              textTransform: 'capitalize',
            }}
          >
            {estadoLabel(consejeria.estado)}
          </div>
        </div>

        <section className="detail-section">
          <h4>Información General</h4>
          <div className="detail-row">
            <span className="label">Fecha</span>
            <span className="value">{formatConsejeriaDate(consejeria.fecha)}</span>
          </div>
          <div className="detail-row">
            <span className="label">Motivo</span>
            <span className="value">{consejeria.motivo}</span>
          </div>
        </section>

        <section className="detail-section">
          <h4>Participantes</h4>
          <div className="detail-row">
            <span className="label">Solicitante</span>
            <span className="value">{solicitanteName}</span>
          </div>
          <div className="detail-row">
            <span className="label">Consejero</span>
            <span className="value">{consejeroName}</span>
          </div>
        </section>

        {consejeria.observaciones && (
          <section className="detail-section">
            <h4>Observaciones</h4>
            <div
              style={{
                backgroundColor: '#f9fafb',
                padding: '12px',
                borderRadius: '8px',
                fontSize: '14px',
                lineHeight: '1.5',
                color: '#374151',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {consejeria.observaciones}
            </div>
          </section>
        )}
      </div>
    </FloatingPanel>
  )
}

export default ConsejeriaDetailModal
