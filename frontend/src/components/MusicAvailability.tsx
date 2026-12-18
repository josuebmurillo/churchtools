// Disponibilidad (app de músicos): cada músico marca en el calendario los días que no puede tocar.
// Quien arma el rol mensual lo ve y la sugerencia no lo pone esos días.
import { useCallback, useEffect, useMemo, useState } from 'react'
import Panel from './Panel'
import { buildUrl, fetchJson } from '../services/api'
import { toLocalDateKey, timeOf } from '../utils/calendar'
import {
  WEEKDAYS,
  monthKeyOf,
  monthLabel,
  monthWeeks,
  shiftMonth,
  positionsOf,
  slotsOf,
  type BandEvent,
  type BandSchedule,
} from '../utils/bands'

type MyAvailability = {
  person_id: number | null
  is_musician: boolean
  unavailable: Array<{ date: string; note?: string | null }>
}

type MyBand = BandEvent & { my_instrument: string }

const url = (path: string) => buildUrl('music', path)

const DAY_FORMAT = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long' })
const dayLabel = (key: string) => {
  const [year, month, day] = key.split('-').map(Number)
  return DAY_FORMAT.format(new Date(year, month - 1, day))
}

const MusicAvailability = () => {
  const todayKey = toLocalDateKey(new Date())
  const [month, setMonth] = useState(() => monthKeyOf(new Date()))
  const [mine, setMine] = useState<MyAvailability | null>(null)
  const [schedule, setSchedule] = useState<BandSchedule | null>(null)
  const [myBands, setMyBands] = useState<MyBand[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [savingDay, setSavingDay] = useState<string | null>(null)
  const [showPast, setShowPast] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [availability, band, bands] = await Promise.all([
        fetchJson<MyAvailability>(url(`/availability/me?month=${month}`)),
        fetchJson<BandSchedule>(url(`/band-schedule?month=${month}`)),
        fetchJson<MyBand[]>(url(`/band-schedule/me?month=${month}`)),
      ])
      setMine(availability)
      setSchedule(band)
      setMyBands(bands)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar tu disponibilidad.')
    } finally {
      setLoading(false)
    }
  }, [month])

  useEffect(() => {
    void load()
  }, [load])

  const offDays = useMemo(() => new Set(mine?.unavailable.map((item) => item.date) ?? []), [mine])
  const cultosByDay = useMemo(() => {
    const map = new Map<string, BandEvent[]>()
    schedule?.events.forEach((event) => {
      const key = event.date.slice(0, 10)
      map.set(key, [...(map.get(key) ?? []), event])
    })
    return map
  }, [schedule])
  const playingByDay = useMemo(() => {
    const map = new Map<string, string[]>()
    myBands.forEach((band) => {
      const key = band.date.slice(0, 10)
      map.set(key, [...(map.get(key) ?? []), band.my_instrument])
    })
    return map
  }, [myBands])

  const linked = Boolean(mine?.person_id)

  const toggleDay = async (day: string) => {
    if (!linked || day < todayKey || savingDay) return
    const available = offDays.has(day)
    setSavingDay(day)
    setError(null)
    // Se muestra el cambio al instante; si falla, se vuelve atrás.
    setMine((current) =>
      current
        ? {
            ...current,
            unavailable: available
              ? current.unavailable.filter((item) => item.date !== day)
              : [...current.unavailable, { date: day }],
          }
        : current
    )
    try {
      await fetchJson(url('/availability/me'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: day, available }),
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el día.')
      void load()
    } finally {
      setSavingDay(null)
    }
  }

  const upcomingOff = [...offDays].filter((day) => day >= todayKey).length

  return (
    <section className="section-grid">
      <Panel
        title="Mi disponibilidad"
        subtitle="Toca los días que no puedes tocar. Quien arma el rol no te pondrá esos días."
        className="module-panel--full"
      >
        <div className="month-nav">
          <button type="button" className="action-button ghost" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Mes anterior">
            ‹
          </button>
          <strong aria-live="polite">{monthLabel(month)}</strong>
          <button type="button" className="action-button ghost" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Mes siguiente">
            ›
          </button>
          {month !== monthKeyOf(new Date()) && (
            <button type="button" className="action-button ghost" onClick={() => setMonth(monthKeyOf(new Date()))}>
              Hoy
            </button>
          )}
        </div>

        {error && <div className="notice notice--error" role="alert">{error}</div>}

        {!loading && mine && !linked && (
          <div className="notice">
            Tu cuenta todavía no está vinculada a tu ficha de persona, así que no puedes marcar días. Pide a un
            administrador que la vincule en Usuarios.
          </div>
        )}
        {!loading && linked && mine && !mine.is_musician && (
          <div className="notice">
            Aún no estás en el equipo de alabanza. Puedes marcar tus días igual; quien arma el rol te agregará.
          </div>
        )}

        <div className="availability-legend">
          <span><i className="availability-dot is-off" /> No disponible</span>
          <span><i className="availability-dot is-culto" /> Culto</span>
          <span><i className="availability-dot is-playing" /> Tocas</span>
          {linked && <span className="availability-legend__count">{upcomingOff} día(s) sin tocar por delante</span>}
        </div>

        <div className={`availability-calendar ${loading ? 'is-loading' : ''}`} role="grid" aria-label={`Disponibilidad de ${monthLabel(month)}`}>
          <div className="availability-calendar__head" role="row">
            {WEEKDAYS.map((day) => (
              <span key={day} role="columnheader">{day}</span>
            ))}
          </div>
          {monthWeeks(month).map((week, index) => (
            <div key={index} className="availability-calendar__week" role="row">
              {week.map((day, dayIndex) => {
                if (!day) return <span key={`empty-${dayIndex}`} className="availability-day is-empty" />
                const off = offDays.has(day)
                const past = day < todayKey
                const cultos = cultosByDay.get(day) ?? []
                const playing = playingByDay.get(day) ?? []
                const classes = [
                  'availability-day',
                  off ? 'is-off' : '',
                  past ? 'is-past' : '',
                  day === todayKey ? 'is-today' : '',
                  cultos.length ? 'has-culto' : '',
                  playing.length ? 'is-playing' : '',
                ]
                  .filter(Boolean)
                  .join(' ')
                const status = off ? 'no disponible' : 'disponible'
                return (
                  <button
                    key={day}
                    type="button"
                    role="gridcell"
                    className={classes}
                    disabled={!linked || past || savingDay === day}
                    aria-pressed={off}
                    aria-label={`${dayLabel(day)}: ${status}${cultos.length ? `, ${cultos.map((c) => c.name).join(', ')}` : ''}`}
                    onClick={() => void toggleDay(day)}
                  >
                    <span className="availability-day__number">{Number(day.slice(8))}</span>
                    {cultos.map((culto) => (
                      <span key={culto.event_id} className="availability-day__culto">
                        {timeOf(culto.date) || 'Culto'}
                      </span>
                    ))}
                    {playing.length > 0 && <span className="availability-day__playing">{playing.join(', ')}</span>}
                    {off && <span className="availability-day__off">No disponible</span>}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </Panel>

      <Panel
        title="Rol del mes"
        subtitle="Quién toca qué en cada culto. Lo arma quien coordina el equipo de alabanza."
        className="module-panel--full"
      >
        {loading ? (
          <div className="table-row loading">Cargando…</div>
        ) : !schedule || schedule.events.length === 0 ? (
          <div className="summary-empty">No hay cultos este mes.</div>
        ) : !schedule.events.some((event) => event.saved) ? (
          <div className="summary-empty">El rol de este mes todavía no está listo.</div>
        ) : (
          <>
            <p className="band-mine-summary">
              {myBands.length === 0
                ? 'Este mes no te toca tocar.'
                : `Te toca tocar ${myBands.length} ${myBands.length === 1 ? 'vez' : 'veces'} este mes.`}
            </p>
            <ul className="band-grid band-grid--readonly">
              {schedule.events
                .filter((event) => event.saved && (showPast || event.date.slice(0, 10) >= todayKey))
                .map((event) => {
                  const key = event.date.slice(0, 10)
                  const myId = mine?.person_id ?? null
                  const me = myId === null ? undefined : event.assignments.find((item) => item.person_id === myId)
                  const clash = me && offDays.has(key) && !me.agreed
                  return (
                    <li key={event.event_id} className={`band-card ${me ? 'is-mine' : ''} ${clash ? 'is-clash' : ''}`}>
                      <div className="band-card__head">
                        <div>
                          <strong>
                            {dayLabel(key)}
                            {timeOf(event.date) ? ` · ${timeOf(event.date)}` : ''}
                          </strong>
                          <span>{event.name}</span>
                        </div>
                        {me && <span className="band-status band-status--saved">Tocas: {me.instrument}</span>}
                      </div>
                      <ul className="band-slots band-slots--readonly">
                        {slotsOf(positionsOf(event, schedule.positions), event.assignments).map(({ instrument, index, assignment }) => (
                          <li
                            key={`${instrument}-${index}`}
                            className={`${assignment ? '' : 'is-empty'} ${assignment && myId !== null && assignment.person_id === myId ? 'is-me' : ''}`}
                          >
                            <span className="band-slots__instrument">{instrument}</span>
                            <span>
                              {assignment ? assignment.name : 'Sin asignar'}
                              {assignment?.guest && <small className="band-guest-tag"> · invitado</small>}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {me?.agreed && (
                        <small className="band-slots__agreed">Acordaste tocar este día aunque lo marcaste como no disponible.</small>
                      )}
                      {clash && (
                        <small className="my-bands__warn">Marcaste este día como no disponible: avisa a quien arma el rol.</small>
                      )}
                    </li>
                  )
                })}
            </ul>
            {schedule.events.some((event) => event.saved && event.date.slice(0, 10) < todayKey) && (
              <label className="checkbox-inline">
                <input type="checkbox" checked={showPast} onChange={(event) => setShowPast(event.target.checked)} />
                Ver también los cultos que ya pasaron
              </label>
            )}
          </>
        )}
      </Panel>
    </section>
  )
}

export default MusicAvailability
