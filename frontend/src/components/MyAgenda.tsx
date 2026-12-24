// "Mi agenda": los eventos a los que está invitada la persona (por su equipo, su ministerio,
// toda la iglesia o una invitación individual) y su respuesta a cada uno.
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  RSVP_LABELS,
  fetchMyAgenda,
  saveMyRsvp,
  type AgendaEvent,
  type MyAgenda as MyAgendaData,
  type RsvpStatus,
} from '../services/agenda'
import { splitAgenda } from '../utils/agenda'
import { dateKeyOf, formatShortDate, relativeDayLabel, timeOf, toLocalDateKey } from '../utils/calendar'

const RSVP_ORDER: RsvpStatus[] = ['confirmado', 'tal_vez', 'no_asiste']

type Tab = 'pendientes' | 'proximos' | 'pasados'

// Los eventos de toda la iglesia son muchos (cultos cada semana): se muestran los más cercanos.
const GENERAL_PREVIEW = 3

const AgendaCard = ({
  event,
  todayKey,
  readOnly,
  onAnswer,
}: {
  event: AgendaEvent
  todayKey: string
  readOnly: boolean
  onAnswer: (event: AgendaEvent, status: RsvpStatus, note?: string) => Promise<void>
}) => {
  const [saving, setSaving] = useState<RsvpStatus | null>(null)
  const [error, setError] = useState('')
  const [noteOpen, setNoteOpen] = useState(Boolean(event.rsvp_note))
  const [note, setNote] = useState(event.rsvp_note ?? '')
  const dayKey = dateKeyOf(event.date)
  const relative = relativeDayLabel(dayKey, todayKey)
  const time = timeOf(event.date)
  const shifts = event.shifts ?? []
  // Los turnos se muestran aparte; "Te invitaron por" solo lista grupos e invitaciones.
  const invitedBy = event.reasons.filter((reason) => !reason.startsWith('Turno:'))
  // "vie, 18 dic" → "vie" y "dic" para el bloque de fecha.
  const [weekday = '', , month = ''] = formatShortDate(dayKey).replace(',', '').split(' ')

  const answer = async (status: RsvpStatus, nextNote = note) => {
    setSaving(status)
    setError('')
    try {
      await onAnswer(event, status, nextNote)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar tu respuesta.')
    } finally {
      setSaving(null)
    }
  }

  return (
    <li className={`agenda-card ${event.rsvp ? `agenda-card--${event.rsvp}` : 'agenda-card--pending'}`}>
      <div className="agenda-card__date" aria-hidden="true">
        <span className="agenda-card__weekday">{weekday}</span>
        <strong>{Number(dayKey.split('-')[2]) || '–'}</strong>
        <span>{month}</span>
      </div>
      <div className="agenda-card__body">
        <div className="agenda-card__title">
          <h3>{event.name}</h3>
          {relative && <span className={`summary-day-badge ${relative === 'Hoy' ? 'is-today' : ''}`}>{relative}</span>}
        </div>
        <p className="agenda-card__meta">
          {formatShortDate(dayKey)}
          {time && ` · ${time}`}
          {' · '}
          <span className="agenda-audience">{event.audience_label}</span>
        </p>
        {invitedBy.length > 0 && <p className="agenda-card__why">Te invitaron por: {invitedBy.join(' y ')}</p>}
        {shifts.length > 0 && (
          <ul className="agenda-shifts" aria-label="Tus turnos">
            {shifts.map((shift, index) => (
              <li key={index} className={`agenda-shift ${shift.estado === 'pendiente' ? 'is-pending' : ''}`}>
                <span className="agenda-shift__label">Tu turno</span>
                <strong>{shift.role}</strong>
                {(shift.inicio || shift.fin) && (
                  <span className="agenda-time">
                    {timeOf(shift.inicio) || '--:--'}
                    {shift.fin ? `–${timeOf(shift.fin)}` : ''}
                  </span>
                )}
                {shift.estado === 'pendiente' && <span className="demo-meta">por confirmar</span>}
              </li>
            ))}
          </ul>
        )}
        {event.schedules.length > 0 && (
          <details className="agenda-card__schedule">
            <summary>Cronograma ({event.schedules.length})</summary>
            <ul>
              {event.schedules.map((item, index) => (
                <li key={index}>
                  <span className="agenda-time">
                    {timeOf(item.inicio) || '--:--'}
                    {item.fin ? `–${timeOf(item.fin)}` : ''}
                  </span>
                  <span>{item.tipo || 'Actividad'}</span>
                  {item.observacion && <span className="demo-meta">{item.observacion}</span>}
                </li>
              ))}
            </ul>
          </details>
        )}

        {readOnly ? (
          <p className="agenda-card__answered">
            {event.rsvp ? `Respondiste: ${RSVP_LABELS[event.rsvp]}` : 'No respondiste'}
          </p>
        ) : (
          <>
            <div className="agenda-rsvp" role="group" aria-label={`¿Asistirás a ${event.name}?`}>
              {RSVP_ORDER.map((status) => (
                <button
                  key={status}
                  type="button"
                  className={`agenda-rsvp__option agenda-rsvp__option--${status} ${event.rsvp === status ? 'is-selected' : ''}`}
                  aria-pressed={event.rsvp === status}
                  disabled={saving !== null}
                  onClick={() => answer(status)}
                >
                  {saving === status ? 'Guardando…' : RSVP_LABELS[status]}
                </button>
              ))}
            </div>
            {noteOpen ? (
              <form
                className="agenda-note"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (event.rsvp) void answer(event.rsvp, note)
                }}
              >
                <input
                  className="input"
                  value={note}
                  maxLength={300}
                  placeholder="Ej.: llego 15 minutos tarde"
                  onChange={(e) => setNote(e.target.value)}
                  aria-label="Comentario para quien organiza"
                />
                <button type="submit" className="action-button" disabled={!event.rsvp || saving !== null}>
                  Guardar comentario
                </button>
                {!event.rsvp && <span className="demo-meta">Primero elige si asistirás.</span>}
              </form>
            ) : (
              <button type="button" className="link-button" onClick={() => setNoteOpen(true)}>
                Agregar un comentario
              </button>
            )}
          </>
        )}
        {error && (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        )}
      </div>
    </li>
  )
}

const MyAgenda = () => {
  const [data, setData] = useState<MyAgendaData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Tab>('pendientes')
  const [flash, setFlash] = useState('')
  const [showAllGeneral, setShowAllGeneral] = useState(false)
  const todayKey = toLocalDateKey(new Date())

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const agenda = await fetchMyAgenda()
      setData(agenda)
      // Si no queda nada por responder, se abre directo en "Próximos".
      if (!agenda.upcoming.some((item) => !item.rsvp)) setTab((current) => (current === 'pendientes' ? 'proximos' : current))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar tu agenda.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const pending = useMemo(() => data?.upcoming.filter((item) => !item.rsvp) ?? [], [data])
  const confirmed = useMemo(() => data?.upcoming.filter((item) => item.rsvp === 'confirmado').length ?? 0, [data])

  const handleAnswer = async (event: AgendaEvent, status: RsvpStatus, note?: string) => {
    const saved = await saveMyRsvp(event.id, status, note)
    setData((current) =>
      current
        ? {
            ...current,
            upcoming: current.upcoming.map((item) =>
              item.id === event.id ? { ...item, rsvp: saved.status, rsvp_note: saved.note } : item
            ),
          }
        : current
    )
    setFlash(`Guardado: ${RSVP_LABELS[status].toLowerCase()} a «${event.name}».`)
    window.setTimeout(() => setFlash(''), 3500)
  }

  if (loading && !data) {
    return <div className="loading">Cargando tu agenda…</div>
  }

  if (error && !data) {
    return (
      <section className="module-panel agenda">
        <p className="notice notice--error" role="alert">
          {error}
        </p>
        <button type="button" className="action-button" onClick={() => void load()}>
          Reintentar
        </button>
      </section>
    )
  }

  if (data && !data.linked) {
    return (
      <section className="module-panel agenda">
        <header className="agenda-header">
          <span className="kicker">Voluntarios</span>
          <h2>Mi agenda</h2>
        </header>
        <div className="summary-empty">
          Tu cuenta todavía no está vinculada a tu ficha de persona, así que no podemos saber en qué equipos sirves.
          Pide a un administrador que la vincule en Usuarios.
        </div>
      </section>
    )
  }

  const list = tab === 'pendientes' ? pending : tab === 'proximos' ? (data?.upcoming ?? []) : (data?.past ?? [])
  const { mine, general } = splitAgenda(list)
  // Sin eventos propios no hay de qué separarlos: se muestra la lista completa.
  const visibleGeneral = showAllGeneral || !mine.length ? general : general.slice(0, GENERAL_PREVIEW)
  const renderCards = (items: AgendaEvent[]) => (
    <ul className="agenda-list">
      {items.map((event) => (
        <AgendaCard
          key={`${tab}-${event.id}`}
          event={event}
          todayKey={todayKey}
          readOnly={tab === 'pasados'}
          onAnswer={handleAnswer}
        />
      ))}
    </ul>
  )
  const emptyText =
    tab === 'pendientes'
      ? 'Todo respondido. ¡Gracias!'
      : tab === 'proximos'
        ? 'No tienes eventos próximos.'
        : 'No hubo eventos tuyos en los últimos 30 días.'

  return (
    <section className="module-panel agenda">
      <header className="agenda-header">
        <div>
          <span className="kicker">Voluntarios</span>
          <h2>Mi agenda{data?.person?.name ? `, ${data.person.name.split(' ')[0]}` : ''}</h2>
          <p className="demo-meta">
            Eventos de tus equipos y ministerios, los de toda la iglesia y a los que te invitaron.
          </p>
        </div>
        <button type="button" className="action-button ghost" onClick={() => void load()} disabled={loading}>
          {loading ? 'Actualizando…' : 'Actualizar'}
        </button>
      </header>

      <div className="agenda-stats">
        <div className={`card summary-kpi ${pending.length ? 'summary-kpi--warn' : ''}`}>
          <span className="demo-label">Por responder</span>
          <strong className="demo-value">{pending.length}</strong>
        </div>
        <div className="card summary-kpi">
          <span className="demo-label">Próximos</span>
          <strong className="demo-value">{data?.upcoming.length ?? 0}</strong>
        </div>
        <div className="card summary-kpi">
          <span className="demo-label">Confirmados</span>
          <strong className="demo-value">{confirmed}</strong>
        </div>
      </div>

      <div className="agenda-tabs" role="tablist">
        {(
          [
            ['pendientes', `Por responder (${pending.length})`],
            ['proximos', 'Próximos'],
            ['pasados', 'Pasados'],
          ] as Array<[Tab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? 'is-active' : ''}
            onClick={() => {
              setTab(key)
              setShowAllGeneral(false)
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {flash && (
        <p className="notice notice--success" role="status">
          {flash}
        </p>
      )}

      {list.length === 0 ? (
        <div className="summary-empty">{emptyText}</div>
      ) : (
        <>
          {mine.length > 0 && (
            <div className="agenda-group">
              <h3>
                Para ti <small>{mine.length}</small>
              </h3>
              {renderCards(mine)}
            </div>
          )}
          {general.length > 0 && (
            <div className="agenda-group">
              <h3>
                Para toda la iglesia <small>{general.length}</small>
              </h3>
              {renderCards(visibleGeneral)}
              {visibleGeneral.length < general.length && (
                <button
                  type="button"
                  className="action-button ghost agenda-group__more"
                  onClick={() => setShowAllGeneral(true)}
                >
                  Ver {general.length - visibleGeneral.length} más
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}

export default MyAgenda
