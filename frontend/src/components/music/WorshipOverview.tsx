import { useEffect, useMemo, useRef, useState } from 'react'
import { buildCalendarDays, formatShortDate, relativeDayLabel, toLocalDateKey } from '../../utils/calendar'
import { eventDateKey, type RehearsalCard } from '../../utils/rehearsals'
import Panel from '../Panel'

type WorshipCalendarItem = {
  id: string
  eventId: number
  title: string
  timeLabel: string
}

type WorshipOverviewProps = {
  loading: boolean
  rehearsalCards: RehearsalCard[]
  upcomingRehearsalCards: RehearsalCard[]
  pastRehearsalCards: RehearsalCard[]
  selectedRehearsal: RehearsalCard | null
  todayKey: string
  onOpenEvent: (eventId: number, section: 'ensayo' | 'setlist') => void
}

/** General: los próximos cultos con Alabanza y Adoración, y su calendario. */
const WorshipOverview = ({
  loading,
  rehearsalCards,
  upcomingRehearsalCards,
  pastRehearsalCards,
  selectedRehearsal,
  todayKey,
  onOpenEvent,
}: WorshipOverviewProps) => {
  const [showPastRehearsals, setShowPastRehearsals] = useState(false)
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })
  const calendarClickTimeoutRef = useRef<number | null>(null)

  const calendarMonthLabel = useMemo(
    () =>
      calendarMonth.toLocaleDateString('es-ES', {
        month: 'long',
        year: 'numeric',
      }),
    [calendarMonth]
  )

  const worshipCalendarDays = useMemo(() => buildCalendarDays(calendarMonth), [calendarMonth])

  const worshipCalendarItemsByDate = useMemo(() => {
    const map = new Map<string, WorshipCalendarItem[]>()
    const addItem = (dateKey: string, item: WorshipCalendarItem) => {
      if (!map.has(dateKey)) {
        map.set(dateKey, [])
      }
      map.get(dateKey)?.push(item)
    }

    rehearsalCards.forEach((item) => {
      // La clave del calendario es solo el día (YYYY-MM-DD); event.date trae también la hora.
      const dateKey = eventDateKey(item)
      if (!dateKey) return
      addItem(dateKey, {
        id: `worship-calendar-${item.schedule.id}`,
        eventId: item.schedule.event_id,
        title: item.eventName,
        timeLabel: `${item.startTime} - ${item.endTime}`,
      })
    })

    map.forEach((items) => {
      items.sort((left, right) => left.timeLabel.localeCompare(right.timeLabel))
    })
    return map
  }, [rehearsalCards])

  const clearCalendarClickTimeout = () => {
    if (calendarClickTimeoutRef.current === null) return
    window.clearTimeout(calendarClickTimeoutRef.current)
    calendarClickTimeoutRef.current = null
  }

  const handleCalendarEventClick = (eventId: number) => {
    clearCalendarClickTimeout()
    calendarClickTimeoutRef.current = window.setTimeout(() => {
      onOpenEvent(eventId, 'ensayo')
      calendarClickTimeoutRef.current = null
    }, 220)
  }

  const handleCalendarEventDoubleClick = (eventId: number) => {
    clearCalendarClickTimeout()
    onOpenEvent(eventId, 'setlist')
  }

  useEffect(() => () => {
    clearCalendarClickTimeout()
  }, [])

  return (
    <section className="section-grid">
      <Panel
        title="Próximos cultos y eventos de Alabanza y Adoración"
        subtitle="Selecciona la acción: ensayar o editar setlist del culto."
        className="module-panel--full"
      >
        {loading ? (
          <div className="table-row loading">Cargando cultos...</div>
        ) : rehearsalCards.length === 0 ? (
          <div className="music-empty-state">
            <strong>No hay cultos con Alabanza y Adoración</strong>
            <span>
              Cuando un evento tenga en su cronograma un bloque de tipo “Alabanza y Adoración”, aparecerá aquí con su
              setlist.
            </span>
          </div>
        ) : (
          <>
          {upcomingRehearsalCards.length === 0 && (
            <div className="music-empty-state">
              <strong>No hay cultos próximos</strong>
              <span>Los cultos anteriores siguen disponibles abajo.</span>
            </div>
          )}
          <div className="music-rehearsal-grid">
            {(showPastRehearsals
              ? [...upcomingRehearsalCards, ...pastRehearsalCards]
              : upcomingRehearsalCards.slice(0, 8)
            ).map((item) => {
              const isActive = selectedRehearsal?.schedule.id === item.schedule.id
              const dayKey = eventDateKey(item)
              const relative = relativeDayLabel(dayKey, todayKey)
              const isPast = dayKey < todayKey
              return (
                <article
                  key={`rehearsal-card-${item.schedule.id}`}
                  className={`music-rehearsal-card ${isActive ? 'active' : ''} ${isPast ? 'is-past' : ''}`}
                >
                  <div className="music-rehearsal-card__date">
                    <span className="music-rehearsal-card__day">{formatShortDate(dayKey)}</span>
                    {relative && (
                      <span className={`music-rehearsal-card__relative ${relative === 'Hoy' ? 'is-today' : ''}`}>
                        {relative}
                      </span>
                    )}
                  </div>
                  <strong>{item.eventName}</strong>
                  <span className="music-rehearsal-card__time">
                    Alabanza {item.startTime} – {item.endTime}
                  </span>
                  <span
                    className={`music-rehearsal-card__count ${item.songsCount === 0 ? 'is-empty' : ''}`}
                  >
                    {item.songsCount === 0
                      ? 'Setlist sin canciones'
                      : `${item.songsCount} ${item.songsCount === 1 ? 'canción' : 'canciones'} en el setlist`}
                  </span>
                  <div className="music-library-actions">
                    <button
                      className="action-button ghost music-card-action"
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        onOpenEvent(item.schedule.event_id, 'ensayo')
                      }}
                    >
                      Ensayar
                    </button>
                    <button
                      className="action-button music-card-action music-card-action--primary"
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        onOpenEvent(item.schedule.event_id, 'setlist')
                      }}
                    >
                      {item.songsCount === 0 ? 'Armar setlist' : 'Editar setlist'}
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
          {(pastRehearsalCards.length > 0 || upcomingRehearsalCards.length > 8) && (
            <button
              type="button"
              className="action-button ghost music-rehearsal-toggle"
              onClick={() => setShowPastRehearsals((value) => !value)}
              aria-expanded={showPastRehearsals}
            >
              {showPastRehearsals
                ? 'Mostrar solo los próximos'
                : `Ver todos (${upcomingRehearsalCards.length} próximos, ${pastRehearsalCards.length} anteriores)`}
            </button>
          )}
          </>
        )}
      </Panel>

      <Panel
        title="Calendario de Alabanza y Adoración"
        subtitle="Solo se muestran eventos cuyo cronograma tiene tipo Alabanza y Adoración."
        className="module-panel--full"
      >
        <div className="calendar-main">
          <div className="calendar-header">
            <h3>{calendarMonthLabel}</h3>
            <div className="form-actions">
              <button
                className="action-button ghost"
                type="button"
                onClick={() =>
                  setCalendarMonth(
                    (previous) => new Date(previous.getFullYear(), previous.getMonth() - 1, 1)
                  )
                }
              >
                ◀ Mes anterior
              </button>
              <button
                className="action-button ghost"
                type="button"
                onClick={() =>
                  setCalendarMonth(
                    (previous) => new Date(previous.getFullYear(), previous.getMonth() + 1, 1)
                  )
                }
              >
                Mes siguiente ▶
              </button>
            </div>
          </div>

          <div className="calendar-grid">
            {['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'].map((label) => (
              <div key={`music-calendar-header-${label}`} className="calendar-grid__header">
                {label}
              </div>
            ))}

            {worshipCalendarDays.map((day, index) => {
              if (!day) {
                return <div key={`music-calendar-empty-${index}`} className="calendar-day calendar-day--empty" />
              }

              const dateKey = toLocalDateKey(day)
              const items = worshipCalendarItemsByDate.get(dateKey) ?? []
              const isToday = dateKey === todayKey
              return (
                <div
                  key={`music-calendar-day-${dateKey}`}
                  className={`calendar-day ${isToday ? 'calendar-day--today' : ''}`}
                  aria-current={isToday ? 'date' : undefined}
                >
                  <div className="calendar-day__header">{day.getDate()}</div>
                  <div className="calendar-day__events">
                    {items.length === 0 ? null : (
                      items.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className="calendar-event calendar-event--event"
                          onClick={() => handleCalendarEventClick(item.eventId)}
                          onDoubleClick={() => handleCalendarEventDoubleClick(item.eventId)}
                          title={`${item.title} · ${item.timeLabel}`}
                        >
                          <strong>{item.title}</strong>
                          <small>{item.timeLabel}</small>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </Panel>
    </section>
  )
}

export default WorshipOverview
