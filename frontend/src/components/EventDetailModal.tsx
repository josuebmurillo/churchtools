import { useState } from 'react'
import type { Event, Reservation, Facility } from '../types'
import FloatingPanel from './FloatingPanel'

type EventDetailModalProps = {
  isOpen: boolean
  event: Event | null
  reservation: Reservation | null
  timeline: string | null
  ministry: string
  facility: Facility | null
  responsableName: string
  onClose: () => void
  onEdit: (event: Event) => void
  onDelete: () => void
}

type TabType = 'detalles' | 'cronograma' | 'reserva'

const EventDetailModal = ({
  isOpen,
  event,
  reservation,
  timeline,
  ministry,
  facility,
  responsableName,
  onClose,
  onEdit,
  onDelete,
}: EventDetailModalProps) => {
  const [activeTab, setActiveTab] = useState<TabType>('detalles')

  if (!event) return null

  const panelActions = (
    <div style={{ display: 'flex', gap: '8px' }}>
      <button
        className="action-button"
        onClick={() => onEdit(event)}
        type="button"
      >
        Editar
      </button>
      <button
        className="action-button danger"
        onClick={onDelete}
        type="button"
      >
        Eliminar
      </button>
    </div>
  )

  const timelineLines = timeline ? timeline.split('\n').filter(Boolean) : []

  return (
    <FloatingPanel
      isOpen={isOpen}
      title={event.name}
      onClose={onClose}
      actions={panelActions}
      size="large"
    >
      <div className="floating-panel__tabs">
        <button
          className={`floating-panel__tab ${activeTab === 'detalles' ? 'floating-panel__tab--active' : ''}`}
          onClick={() => setActiveTab('detalles')}
          type="button"
        >
          Detalles
        </button>
        {timelineLines.length > 0 && (
          <button
            className={`floating-panel__tab ${activeTab === 'cronograma' ? 'floating-panel__tab--active' : ''}`}
            onClick={() => setActiveTab('cronograma')}
            type="button"
          >
            Cronograma
          </button>
        )}
        {reservation && (
          <button
            className={`floating-panel__tab ${activeTab === 'reserva' ? 'floating-panel__tab--active' : ''}`}
            onClick={() => setActiveTab('reserva')}
            type="button"
          >
            Reserva
          </button>
        )}
      </div>

      {/* TAB: DETALLES */}
      {activeTab === 'detalles' && (
        <section className="detail-section">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
            <div>
              <h4 style={{ margin: '0 0 16px 0', fontSize: '14px', fontWeight: '600', color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Información General
              </h4>
              <div className="detail-row">
                <span className="label">Fecha</span>
                <span className="value">{event.date || '—'}</span>
              </div>
              <div className="detail-row">
                <span className="label">Horario</span>
                <span className="value">{event.schedule || '—'}</span>
              </div>
              <div className="detail-row">
                <span className="label">Ministerio</span>
                <span className="value">{ministry || 'Sin ministerio'}</span>
              </div>
              <div className="detail-row">
                <span className="label">Tipo</span>
                <span className="value">{event.is_worship ? '🎵 Adoración' : '📋 General'}</span>
              </div>
            </div>

            {facility && (
              <div>
                <h4 style={{ margin: '0 0 16px 0', fontSize: '14px', fontWeight: '600', color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Espacio Asignado
                </h4>
                <div className="detail-row">
                  <span className="label">Espacio</span>
                  <span className="value">{facility.name}</span>
                </div>
                <div className="detail-row">
                  <span className="label">Capacidad</span>
                  <span className="value">{facility.capacity || '—'}</span>
                </div>
                <div className="detail-row">
                  <span className="label">Ubicación</span>
                  <span className="value">{facility.location || '—'}</span>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB: CRONOGRAMA */}
      {activeTab === 'cronograma' && timelineLines.length > 0 && (
        <section className="detail-section">
          <h4>Línea de Tiempo</h4>
          <div className="timeline-list">
            {timelineLines.map((line, i) => {
              const parts = line.split('|').map((p) => p.trim())
              const time = parts[0] || ''
              const type = parts[1] || ''
              const observation = parts[2] || ''
              const personId = parts[3] || ''

              return (
                <div
                  key={i}
                  style={{
                    padding: '12px',
                    border: '1px solid #e5e7eb',
                    borderRadius: '8px',
                    marginBottom: '8px',
                    backgroundColor: '#f9fafb',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <strong style={{ fontSize: '14px' }}>{time}</strong>
                    <span
                      style={{
                        backgroundColor: '#dbeafe',
                        color: '#0369a1',
                        padding: '2px 8px',
                        borderRadius: '4px',
                        fontSize: '11px',
                        fontWeight: '500',
                      }}
                    >
                      {type}
                    </span>
                  </div>
                  {observation && <p style={{ margin: '6px 0 0 0', fontSize: '13px', color: '#6b7280' }}>{observation}</p>}
                  {personId && <p style={{ margin: '4px 0 0 0', fontSize: '11px', color: '#9ca3af' }}>Responsable: #{personId}</p>}
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* TAB: RESERVA */}
      {activeTab === 'reserva' && reservation && (
        <section className="detail-section">
          <h4>Detalles de Reserva</h4>
          <div className="detail-row">
            <span className="label">Estado</span>
            <span
              className="value"
              style={{
                display: 'inline-block',
                backgroundColor:
                  reservation.estado?.toLowerCase() === 'confirmada' ? '#d1fae5' : '#fef3c7',
                color:
                  reservation.estado?.toLowerCase() === 'confirmada' ? '#065f46' : '#92400e',
                padding: '4px 12px',
                borderRadius: '12px',
                fontSize: '12px',
                fontWeight: '500',
              }}
            >
              {reservation.estado || '—'}
            </span>
          </div>
          <div className="detail-row">
            <span className="label">Hora de Inicio</span>
            <span className="value">{reservation.inicio || '—'}</span>
          </div>
          <div className="detail-row">
            <span className="label">Hora de Fin</span>
            <span className="value">{reservation.fin || '—'}</span>
          </div>
          <div className="detail-row">
            <span className="label">Responsable</span>
            <span className="value">{responsableName || '—'}</span>
          </div>
          <div className="detail-row">
            <span className="label">Espacio</span>
            <span className="value">{facility?.name || '—'}</span>
          </div>
        </section>
      )}
    </FloatingPanel>
  )
}

export default EventDetailModal
