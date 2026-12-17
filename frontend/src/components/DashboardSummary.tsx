import type { Event, Facility, Ministry, Reservation } from '../types'
import { dateKeyOf, formatShortDate, relativeDayLabel, toLocalDateKey } from '../utils/calendar'
import Panel from './Panel'

type DashboardSummaryProps = {
  ministriesCount: number
  peopleCount: number
  participationTotal: number
  /** Eventos de hoy a 7 días, ordenados por fecha. */
  upcomingEvents: Event[]
  /** Reservas pendientes de hoy en adelante. */
  pendingReservations: Reservation[]
  facilitiesCount: number
  reservationByEventId: Map<number, Reservation>
  facilitiesById: Map<number, Facility>
  ministriesById: Map<number, Ministry>
  /** Eventos futuros sin espacio reservado. */
  eventsWithoutReservation: Event[]
  onNavigate: (section: 'calendario' | 'ministerios' | 'mapa') => void
}

const timeOf = (value?: string | null) => (value?.includes('T') ? value.split('T')[1].slice(0, 5) : '')

const DayBadge = ({ dateKey, todayKey }: { dateKey: string; todayKey: string }) => {
  const label = relativeDayLabel(dateKey, todayKey)
  if (!label) return null
  return <span className={`summary-day-badge ${label === 'Hoy' ? 'is-today' : ''}`}>{label}</span>
}

const DashboardSummary = ({
  ministriesCount,
  peopleCount,
  participationTotal,
  upcomingEvents,
  pendingReservations,
  facilitiesCount,
  reservationByEventId,
  facilitiesById,
  ministriesById,
  eventsWithoutReservation,
  onNavigate,
}: DashboardSummaryProps) => {
  const todayKey = toLocalDateKey(new Date())
  const kpis = [
    { label: 'Ministerios', value: ministriesCount, meta: 'Áreas registradas' },
    { label: 'Personas', value: peopleCount, meta: 'Miembros activos' },
    { label: 'Participación', value: participationTotal, meta: 'Activos esta semana' },
    { label: 'Eventos', value: upcomingEvents.length, meta: 'En los próximos 7 días' },
    {
      label: 'Reservas pendientes',
      value: pendingReservations.length,
      meta: 'Por confirmar',
      tone: pendingReservations.length > 0 ? 'warn' : undefined,
    },
    { label: 'Espacios', value: facilitiesCount, meta: 'Disponibles' },
  ]

  return (
    <>
      <section className="summary-kpis" aria-label="Indicadores">
        {kpis.map((kpi) => (
          <div key={kpi.label} className={`card summary-kpi ${kpi.tone ? `summary-kpi--${kpi.tone}` : ''}`}>
            <span className="demo-label">{kpi.label}</span>
            <strong className="demo-value">{kpi.value}</strong>
            <span className="demo-meta">{kpi.meta}</span>
          </div>
        ))}
      </section>

      <section className="section-grid">
        <Panel title="Próximos 7 días" subtitle="Eventos programados con lugar y hora.">
          {upcomingEvents.length === 0 ? (
            <div className="summary-empty">No hay eventos en los próximos 7 días.</div>
          ) : (
            <ul className="summary-list">
              {upcomingEvents.slice(0, 6).map((event) => {
                const reservation = reservationByEventId.get(event.id)
                const place = reservation ? facilitiesById.get(reservation.facility_id)?.name : undefined
                const ministry = event.ministry_id ? ministriesById.get(event.ministry_id)?.name : undefined
                const dateKey = dateKeyOf(event.date)
                const time = timeOf(reservation?.inicio) || timeOf(event.date)
                return (
                  <li key={`upcoming-${event.id}`} className="summary-list__item">
                    <div className="summary-list__main">
                      <strong title={event.name}>{event.name}</strong>
                      <span className="demo-meta">
                        {[formatShortDate(dateKey), time, place ?? 'Sin lugar', ministry].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                    <DayBadge dateKey={dateKey} todayKey={todayKey} />
                  </li>
                )
              })}
            </ul>
          )}
          {upcomingEvents.length > 6 && (
            <button type="button" className="action-button ghost summary-more" onClick={() => onNavigate('calendario')}>
              Ver los {upcomingEvents.length} en el calendario
            </button>
          )}
        </Panel>

        <Panel title="Pendientes" subtitle="Reservas por confirmar y eventos sin espacio.">
          {pendingReservations.length === 0 && eventsWithoutReservation.length === 0 ? (
            <div className="summary-empty">Todo al día: no hay reservas por confirmar.</div>
          ) : (
            <ul className="summary-list">
              {pendingReservations.slice(0, 4).map((reservation) => {
                const dateKey = dateKeyOf(reservation.inicio)
                return (
                  <li key={`pending-${reservation.id}`} className="summary-list__item">
                    <div className="summary-list__main">
                      <strong>{facilitiesById.get(reservation.facility_id)?.name ?? 'Espacio'}</strong>
                      <span className="demo-meta">
                        Reserva por confirmar · {formatShortDate(dateKey)}
                        {timeOf(reservation.inicio) ? ` · ${timeOf(reservation.inicio)}` : ''}
                      </span>
                    </div>
                    <span className="summary-status summary-status--warn">Pendiente</span>
                  </li>
                )
              })}
              {eventsWithoutReservation.slice(0, 3).map((event) => (
                <li key={`no-reservation-${event.id}`} className="summary-list__item">
                  <div className="summary-list__main">
                    <strong title={event.name}>{event.name}</strong>
                    <span className="demo-meta">{formatShortDate(dateKeyOf(event.date))} · sin espacio asignado</span>
                  </div>
                  <span className="summary-status">Sin espacio</span>
                </li>
              ))}
            </ul>
          )}
          {pendingReservations.length + eventsWithoutReservation.length > 7 && (
            <button type="button" className="action-button ghost summary-more" onClick={() => onNavigate('calendario')}>
              Revisar en el calendario
            </button>
          )}
        </Panel>

        <Panel title="Accesos rápidos" subtitle="Ir directo a módulos clave.">
          <div className="summary-shortcuts">
            <button className="primary" type="button" onClick={() => onNavigate('calendario')}>
              Crear evento o reserva
            </button>
            <button className="action-button" type="button" onClick={() => onNavigate('ministerios')}>
              Gestionar ministerios
            </button>
            <button className="action-button" type="button" onClick={() => onNavigate('mapa')}>
              Mapa de la iglesia
            </button>
          </div>
        </Panel>
      </section>
    </>
  )
}

export default DashboardSummary
