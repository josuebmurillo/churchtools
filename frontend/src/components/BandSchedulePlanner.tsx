// Crear rol (app de músicos, solo con music:rol): arma el rol mensual de bandas. La sugerencia
// reparte los puestos de cada culto entre los músicos disponibles; se ajusta puesto por puesto
// y se guarda. En "Integrantes" se define quién toca qué.
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import Panel from './Panel'
import { buildUrl, fetchJson, postJson } from '../services/api'
import type { Person } from '../types'
import { timeOf, toLocalDateKey } from '../utils/calendar'
import {
  availabilityForDay,
  eligibleMusicians,
  loadOf,
  missingOf,
  positionsOf,
  resizePosition,
  monthKeyOf,
  monthLabel,
  shiftMonth,
  slotsOf,
  type BandAssignment,
  type BandEvent,
  type BandPosition,
  type BandSchedule,
  type Musician,
  unavailableMusiciansFor,
  type UnavailableDay,
} from '../utils/bands'

const url = (path: string) => buildUrl('music', path)

const sendJson = <T,>(path: string, method: 'PUT' | 'DELETE', payload?: unknown) =>
  fetchJson<T>(url(path), {
    method,
    headers: payload ? { 'Content-Type': 'application/json' } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
  })

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

const DAY_FORMAT = new Intl.DateTimeFormat('es', { weekday: 'short', day: 'numeric', month: 'short' })
const dayLabel = (date: string) => {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number)
  return DAY_FORMAT.format(new Date(year, month - 1, day))
}

type Tab = 'rol' | 'integrantes'

/** Valor de la lista de un puesto que pide el nombre de un invitado. */
const GUEST = '__invitado'

const BandSchedulePlanner = () => {
  const [tab, setTab] = useState<Tab>('rol')
  const [month, setMonth] = useState(() => monthKeyOf(new Date()))
  const [schedule, setSchedule] = useState<BandSchedule | null>(null)
  const [musicians, setMusicians] = useState<Musician[]>([])
  const [unavailable, setUnavailable] = useState<UnavailableDay[]>([])
  const [dirty, setDirty] = useState<Set<number>>(new Set())
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [replaceSaved, setReplaceSaved] = useState(false)
  const [showPast, setShowPast] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [band, team, off] = await Promise.all([
        fetchJson<BandSchedule>(url(`/band-schedule?month=${month}`)),
        fetchJson<Musician[]>(url('/musicians')),
        fetchJson<UnavailableDay[]>(url(`/availability?month=${month}`)),
      ])
      setSchedule(band)
      setMusicians(team)
      setUnavailable(off)
      setDirty(new Set())
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'No se pudo cargar el rol.' })
    } finally {
      setLoading(false)
    }
  }, [month])

  useEffect(() => {
    void load()
  }, [load])

  const changeMonth = (next: string) => {
    if (dirty.size && !window.confirm('Hay cambios sin guardar en este mes. ¿Cambiar de mes y descartarlos?')) return
    setMessage(null)
    setMonth(next)
  }

  const suggest = async () => {
    if (dirty.size && !window.confirm('La sugerencia reemplaza los cambios sin guardar. ¿Seguir?')) return
    setBusy(true)
    setMessage(null)
    try {
      const plan = (await postJson(url('/band-schedule/suggest'), {
        month,
        replace_saved: replaceSaved,
      })) as BandSchedule
      setSchedule(plan)
      // Solo los cultos que vienen quedan por guardar; los que ya pasaron no se sugieren.
      const todayKey = toLocalDateKey(new Date())
      const pending = plan.events.filter((event) => !event.saved && event.date.slice(0, 10) >= todayKey)
      setDirty(new Set(pending.map((event) => event.event_id)))
      const incomplete = pending.filter((event) => event.missing.length > 0).length
      setMessage({
        kind: 'ok',
        text:
          `Sugerencia lista: revísala y guarda. ` +
          (incomplete ? `${incomplete} culto(s) quedan con puestos sin cubrir.` : 'Todos los puestos quedaron cubiertos.'),
      })
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'No se pudo sugerir el rol.' })
    } finally {
      setBusy(false)
    }
  }

  const updateEvent = (eventId: number, assignments: BandAssignment[], positions?: BandPosition[]) => {
    setSchedule((current) =>
      current
        ? {
            ...current,
            events: current.events.map((event) => {
              if (event.event_id !== eventId) return event
              const nextPositions = positions ?? positionsOf(event, current.positions)
              return {
                ...event,
                positions: nextPositions,
                assignments,
                missing: missingOf(nextPositions, assignments),
              }
            }),
          }
        : current
    )
    setDirty((current) => new Set(current).add(eventId))
  }

  /** Suma o quita un lugar en un puesto del culto; al quitar, sale quien estaba en el último. */
  const resizeSlot = (event: BandEvent, instrument: string, delta: number) => {
    if (!schedule) return
    const positions = resizePosition(positionsOf(event, schedule.positions), instrument, delta)
    const allowed = positions.find((position) => position.instrument === instrument)?.count ?? 0
    const same = event.assignments.filter((item) => item.instrument === instrument)
    const others = event.assignments.filter((item) => item.instrument !== instrument)
    updateEvent(event.event_id, [...others, ...same.slice(0, allowed)], positions)
  }

  /** Saca del culto un lugar concreto (con quien estuviera en él). */
  const removeSlot = (event: BandEvent, instrument: string, index: number) => {
    if (!schedule) return
    const positions = resizePosition(positionsOf(event, schedule.positions), instrument, -1)
    const same = event.assignments.filter((item) => item.instrument === instrument)
    const others = event.assignments.filter((item) => item.instrument !== instrument)
    updateEvent(event.event_id, [...others, ...same.filter((_, position) => position !== index)], positions)
  }

  /** value: '' (vaciar), el id de un integrante o GUEST (pedir el nombre de un invitado). */
  const setSlot = (event: BandEvent, instrument: string, index: number, value: string) => {
    const sameInstrument = event.assignments.filter((item) => item.instrument === instrument)
    const others = event.assignments.filter((item) => item.instrument !== instrument)
    const previous = sameInstrument[index]
    let next = sameInstrument.filter((item) => item !== previous)
    if (value === GUEST) {
      const typed = window.prompt(`${instrument} · ${dayLabel(event.date)}\n\nNombre del invitado (no tiene cuenta en la app):`)
      const guestName = typed?.split(/\s+/).filter(Boolean).join(' ')
      if (!guestName) return
      if (event.assignments.some((item) => item.guest && item.name.toLowerCase() === guestName.toLowerCase())) {
        setMessage({ kind: 'error', text: `${guestName} ya tiene un puesto en ese culto.` })
        return
      }
      const chosen: BandAssignment = { person_id: null, guest_name: guestName, guest: true, name: guestName, instrument }
      next = [...next.slice(0, index), chosen, ...next.slice(index)]
    } else if (value) {
      const personId = Number(value)
      if (previous && previous.person_id === personId) return
      const musician = musicians.find((item) => item.person_id === personId)
      const name = musician?.name ?? ''
      const day = event.date.slice(0, 10)
      const isOff = unavailable.some((item) => item.person_id === personId && item.date === day)
      // Ponerlo aunque marcó el día como no disponible: se asume que lo hablaron por fuera de la app.
      if (
        isOff &&
        !window.confirm(
          `${name} marcó el ${dayLabel(event.date)} como no disponible.\n\n` +
            '¿Lo hablaron y va a tocar? Quedará en el rol como "acordado".'
        )
      ) {
        return
      }
      const chosen = { person_id: personId, name, instrument, unavailable: isOff, agreed: isOff }
      next = [...next.slice(0, index), chosen, ...next.slice(index)]
    }
    updateEvent(event.event_id, [...others, ...next])
  }

  const saveEvents = async (eventIds: number[]) => {
    if (!schedule) return
    setBusy(true)
    setMessage(null)
    const failures: string[] = []
    const saved: BandEvent[] = []
    for (const eventId of eventIds) {
      const event = schedule.events.find((item) => item.event_id === eventId)
      if (!event) continue
      try {
        const result = await sendJson<BandEvent>(`/band-schedule/${eventId}`, 'PUT', {
          positions: positionsOf(event, schedule.positions),
          assignments: event.assignments.map((item) =>
            item.person_id === null
              ? { guest_name: item.guest_name ?? item.name, instrument: item.instrument }
              : { person_id: item.person_id, instrument: item.instrument, agreed: Boolean(item.agreed) }
          ),
        })
        saved.push(result)
      } catch (err) {
        failures.push(`${dayLabel(event.date)}: ${err instanceof Error ? err.message : 'no se pudo guardar'}`)
      }
    }
    setSchedule((current) =>
      current
        ? {
            ...current,
            events: current.events.map((event) => saved.find((item) => item.event_id === event.event_id) ?? event),
          }
        : current
    )
    setDirty((current) => {
      const next = new Set(current)
      saved.forEach((item) => next.delete(item.event_id))
      return next
    })
    setMessage(
      failures.length
        ? { kind: 'error', text: `No se guardaron ${failures.length} culto(s). ${failures.join(' · ')}` }
        : { kind: 'ok', text: saved.length === 1 ? 'Culto guardado.' : `${saved.length} cultos guardados.` }
    )
    setBusy(false)
  }

  const load_ = useMemo(() => loadOf(schedule?.events ?? []), [schedule])
  const offCount = useMemo(() => {
    const counts = new Map<number, number>()
    unavailable.forEach((item) => counts.set(item.person_id, (counts.get(item.person_id) ?? 0) + 1))
    return counts
  }, [unavailable])
  const activeMusicians = musicians.filter((musician) => musician.active)
  // Puestos sin cubrir en los cultos que vienen (los que ya pasaron no cuentan).
  const todayKey = toLocalDateKey(new Date())
  const uncovered =
    schedule?.events
      .filter((event) => event.date.slice(0, 10) >= todayKey)
      .reduce((total, event) => total + event.missing.reduce((n, m) => n + m.count, 0), 0) ?? 0
  const pastCount = schedule?.events.filter((event) => event.date.slice(0, 10) < todayKey).length ?? 0

  return (
    <section className="section-grid">
      <Panel
        title="Crear rol"
        subtitle="Arma el rol mensual de bandas según la disponibilidad de cada músico."
        className="module-panel--full"
        actions={
          <div className="agenda-tabs" role="tablist" aria-label="Rol o integrantes">
            <button type="button" role="tab" aria-selected={tab === 'rol'} className={tab === 'rol' ? 'is-active' : ''} onClick={() => setTab('rol')}>
              Rol del mes
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'integrantes'}
              className={tab === 'integrantes' ? 'is-active' : ''}
              onClick={() => setTab('integrantes')}
            >
              Integrantes ({activeMusicians.length})
            </button>
          </div>
        }
      >
        {message && (
          <div className={`notice ${message.kind === 'error' ? 'notice--error' : 'notice--success'}`} role="status">
            {message.text}
          </div>
        )}

        {tab === 'integrantes' ? (
          <MusiciansEditor musicians={musicians} positions={schedule?.positions ?? []} onChange={setMusicians} />
        ) : (
          <>
            <div className="band-toolbar">
              <div className="month-nav">
                <button type="button" className="action-button ghost" onClick={() => changeMonth(shiftMonth(month, -1))} aria-label="Mes anterior">
                  ‹
                </button>
                <strong aria-live="polite">{monthLabel(month)}</strong>
                <button type="button" className="action-button ghost" onClick={() => changeMonth(shiftMonth(month, 1))} aria-label="Mes siguiente">
                  ›
                </button>
              </div>
              <div className="band-toolbar__actions">
                {pastCount > 0 && (
                  <label className="checkbox-inline">
                    <input type="checkbox" checked={showPast} onChange={(event) => setShowPast(event.target.checked)} />
                    Ver {pastCount} culto(s) que ya pasaron
                  </label>
                )}
                {schedule?.events.some((event) => event.saved) && (
                  <label className="checkbox-inline">
                    <input type="checkbox" checked={replaceSaved} onChange={(event) => setReplaceSaved(event.target.checked)} />
                    Rehacer también los cultos ya guardados
                  </label>
                )}
                <button type="button" className="action-button" disabled={busy || loading || activeMusicians.length === 0} onClick={() => void suggest()}>
                  Sugerir rol
                </button>
                <button type="button" className="primary" disabled={busy || dirty.size === 0} onClick={() => void saveEvents([...dirty])}>
                  {dirty.size ? `Guardar ${dirty.size} culto(s)` : 'Guardar'}
                </button>
                {dirty.size > 0 && (
                  <button type="button" className="action-button ghost" disabled={busy} onClick={() => void load()}>
                    Descartar cambios
                  </button>
                )}
              </div>
            </div>

            {activeMusicians.length === 0 && !loading && (
              <div className="notice">
                Primero agrega a los músicos y sus instrumentos en la pestaña <strong>Integrantes</strong>.
              </div>
            )}

            {schedule && (
              <div className="shifts-stats">
                <span><strong>{schedule.events.length}</strong> cultos</span>
                <span><strong>{activeMusicians.length}</strong> músicos</span>
                <span className={uncovered ? 'is-danger' : ''}><strong>{uncovered}</strong> puestos sin cubrir</span>
                <span className={dirty.size ? 'is-warning' : ''}><strong>{dirty.size}</strong> sin guardar</span>
              </div>
            )}

            {loading ? (
              <div className="table-row loading">Cargando rol…</div>
            ) : !schedule || schedule.events.length === 0 ? (
              <div className="summary-empty">No hay cultos en {monthLabel(month).toLowerCase()}. Crea los cultos en Administración → Calendario.</div>
            ) : !showPast && pastCount === schedule.events.length ? (
              <div className="summary-empty">Los cultos de este mes ya pasaron. Pasa al mes siguiente para armar el rol.</div>
            ) : (
              <ul className="band-grid">
                {schedule.events
                  .filter((event) => showPast || event.date.slice(0, 10) >= todayKey)
                  .map((event) => (
                  <BandCard
                    key={event.event_id}
                    event={event}
                    positions={schedule.positions}
                    musicians={musicians}
                    unavailable={unavailable}
                    isDirty={dirty.has(event.event_id)}
                    busy={busy}
                    onSlot={(instrument, index, value) => setSlot(event, instrument, index, value)}
                    onResize={(instrument, delta) => resizeSlot(event, instrument, delta)}
                    onRemove={(instrument, index) => removeSlot(event, instrument, index)}
                    onSave={() => void saveEvents([event.event_id])}
                  />
                ))}
              </ul>
            )}

            {activeMusicians.length > 0 && schedule && schedule.events.length > 0 && (
              <div className="band-load">
                <h4>Cuántas veces toca cada quien</h4>
                <ul>
                  {[...activeMusicians]
                    .sort((a, b) => (load_.get(b.person_id) ?? 0) - (load_.get(a.person_id) ?? 0) || a.name.localeCompare(b.name, 'es'))
                    .map((musician) => (
                      <li key={musician.id}>
                        <span>{musician.name}</span>
                        <strong>{load_.get(musician.person_id) ?? 0}</strong>
                        {offCount.get(musician.person_id) ? (
                          <small>{offCount.get(musician.person_id)} día(s) no disponible</small>
                        ) : null}
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </>
        )}
      </Panel>
    </section>
  )
}

type BandCardProps = {
  event: BandEvent
  positions: BandPosition[]
  musicians: Musician[]
  unavailable: UnavailableDay[]
  isDirty: boolean
  busy: boolean
  onSlot: (instrument: string, index: number, value: string) => void
  onResize: (instrument: string, delta: number) => void
  onRemove: (instrument: string, index: number) => void
  onSave: () => void
}

const BandCard = ({
  event,
  positions,
  musicians,
  unavailable,
  isDirty,
  busy,
  onSlot,
  onResize,
  onRemove,
  onSave,
}: BandCardProps) => {
  const day = event.date.slice(0, 10)
  const team = availabilityForDay(musicians, day, unavailable)
  const taken = new Set(event.assignments.flatMap((item) => (item.person_id === null ? [] : [item.person_id])))
  const eventPositions = positionsOf(event, positions)
  const slots = slotsOf(eventPositions, event.assignments)
  const guests = event.assignments.filter((item) => item.guest).length
  const past = day < toLocalDateKey(new Date())
  const status = isDirty ? 'Sin guardar' : event.saved ? 'Guardado' : past ? 'Ya pasó' : 'Sin rol'
  return (
    <li className={`band-card ${event.missing.length && !past ? 'is-incomplete' : ''} ${isDirty ? 'is-dirty' : ''} ${past ? 'is-past' : ''}`}>
      <div className="band-card__head">
        <div>
          <strong>{dayLabel(event.date)}{timeOf(event.date) ? ` · ${timeOf(event.date)}` : ''}</strong>
          <span>{event.name}</span>
        </div>
        <span className={`band-status band-status--${isDirty ? 'dirty' : event.saved ? 'saved' : 'empty'}`}>{status}</span>
      </div>
      <div className="band-groups">
        {eventPositions.every((position) => position.count === 0) && (
          <p className="band-card__empty">Este culto no tiene puestos. Arma la banda con las piezas de abajo.</p>
        )}
        {eventPositions
          .filter((position) => position.count > 0)
          .map((position) => (
            <div key={position.instrument} className="band-group">
              <div className="band-group__head">
                <span>{position.instrument}</span>
                {position.count > 1 && <span className="band-group__count">×{position.count}</span>}
              </div>
              <ul className="band-slots band-slots--grouped">
                {slots
                  .filter((slot) => slot.instrument === position.instrument)
                  .map(({ instrument, index, assignment }) => {
                    const label = `${instrument} ${index + 1}, ${dayLabel(event.date)}`
                    const remove = (
                      <button
                        type="button"
                        className="band-slot__remove"
                        title="Quitar este lugar"
                        aria-label={`Quitar el lugar ${label}`}
                        disabled={busy}
                        onClick={() => onRemove(instrument, index)}
                      >
                        ✕
                      </button>
                    )
                    if (assignment?.guest) {
                      return (
                        <li key={`${instrument}-${index}`} className="is-guest">
                          <span className="band-guest">
                            {assignment.name}
                            <small>Invitado</small>
                          </span>
                          {remove}
                        </li>
                      )
                    }
                    const options = eligibleMusicians(musicians, instrument, day, unavailable, taken)
                    const offOptions = unavailableMusiciansFor(musicians, instrument, day, unavailable, taken)
                    const clash = assignment?.unavailable && !assignment.agreed
                    return (
                      <li key={`${instrument}-${index}`} className={assignment ? '' : 'is-empty'}>
                        <select
                          className={`input ${clash ? 'is-warning' : ''}`}
                          value={assignment?.person_id ?? ''}
                          aria-label={label}
                          onChange={(change) => onSlot(instrument, index, change.target.value)}
                        >
                          <option value="">— Sin asignar —</option>
                          {assignment && <option value={assignment.person_id ?? ''}>{assignment.name}</option>}
                          {options.length > 0 && (
                            <optgroup label="Disponibles">
                              {options.map((musician) => (
                                <option key={musician.person_id} value={musician.person_id}>
                                  {musician.name}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {offOptions.length > 0 && (
                            <optgroup label="No disponibles (solo si lo acordaron)">
                              {offOptions.map((musician) => (
                                <option key={musician.person_id} value={musician.person_id}>
                                  {musician.name} · no disponible
                                </option>
                              ))}
                            </optgroup>
                          )}
                          <option value={GUEST}>+ Invitado (sin cuenta)…</option>
                        </select>
                        {remove}
                        {assignment?.agreed && (
                          <small className="band-slots__agreed">Acordado: toca aunque marcó el día como no disponible</small>
                        )}
                        {clash && <small className="band-slots__warn">Marcó este día como no disponible después de armar el rol</small>}
                      </li>
                    )
                  })}
              </ul>
            </div>
          ))}
        <div className="band-pieces" role="group" aria-label={`Sumar puestos, ${dayLabel(event.date)}`}>
          <span>Sumar:</span>
          {eventPositions.map((position) => (
            <button
              key={position.instrument}
              type="button"
              className="band-piece"
              disabled={busy || position.count >= 12}
              aria-label={`Sumar un lugar de ${position.instrument}, ${dayLabel(event.date)}`}
              onClick={() => onResize(position.instrument, 1)}
            >
              + {position.instrument}
            </button>
          ))}
        </div>
      </div>
      {guests > 0 && <p className="band-card__guests">{guests} invitado(s) sin cuenta en la app</p>}
      <details className="band-card__team">
        <summary>
          <span className="band-card__count is-ok">{team.available.length} disponibles</span>
          {team.unavailable.length > 0 && (
            <span className="band-card__count is-off">{team.unavailable.length} no disponibles</span>
          )}
        </summary>
        <ul>
          {team.available.map((musician) => (
            <li key={musician.person_id} className={taken.has(musician.person_id) ? 'is-playing' : ''}>
              <span>{musician.name}</span>
              <small>{musician.instruments.join(', ')}</small>
            </li>
          ))}
          {team.unavailable.map((musician) => (
            <li key={musician.person_id} className={`is-off ${taken.has(musician.person_id) ? 'is-playing' : ''}`}>
              <span>{musician.name}</span>
              <small>No disponible</small>
            </li>
          ))}
        </ul>
      </details>
      {isDirty && (
        <button type="button" className="action-button" disabled={busy} onClick={onSave}>
          Guardar este culto
        </button>
      )}
    </li>
  )
}

type MusiciansEditorProps = {
  musicians: Musician[]
  positions: BandPosition[]
  onChange: (musicians: Musician[]) => void
}

const MusiciansEditor = ({ musicians, positions, onChange }: MusiciansEditorProps) => {
  const instruments = positions.map((position) => position.instrument)
  const [people, setPeople] = useState<Person[]>([])
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<Person | null>(null)
  const [pickedInstruments, setPickedInstruments] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)

  useEffect(() => {
    fetchJson<Person[]>(buildUrl('people', '/people'))
      .then(setPeople)
      .catch(() => setError('No se pudo cargar la lista de personas.'))
  }, [])

  const inTeam = new Set(musicians.map((musician) => musician.person_id))
  const matches =
    query.trim().length < 2
      ? []
      : people
          .filter((person) => !inTeam.has(person.id) && normalize(person.name).includes(normalize(query.trim())))
          .slice(0, 8)

  const replace = (updated: Musician) => onChange(musicians.map((item) => (item.id === updated.id ? updated : item)))

  const save = async (musician: Musician, changes: Partial<Musician>) => {
    const next = { ...musician, ...changes }
    if (next.instruments.length === 0) {
      setError(`${musician.name} tiene que tocar al menos un instrumento. Para sacarle del equipo, usa Quitar.`)
      return
    }
    setBusyId(musician.id)
    setError(null)
    try {
      replace(
        await sendJson<Musician>(`/musicians/${musician.id}`, 'PUT', {
          person_id: next.person_id,
          instruments: next.instruments,
          active: next.active,
        })
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar.')
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (musician: Musician) => {
    if (!window.confirm(`¿Quitar a ${musician.name} del equipo de alabanza? Sus puestos ya guardados se conservan.`)) return
    setBusyId(musician.id)
    try {
      await sendJson(`/musicians/${musician.id}`, 'DELETE')
      onChange(musicians.filter((item) => item.id !== musician.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo quitar.')
    } finally {
      setBusyId(null)
    }
  }

  const add = async (submit: FormEvent) => {
    submit.preventDefault()
    if (!picked || pickedInstruments.length === 0) return
    setError(null)
    try {
      const created = (await postJson(url('/musicians'), {
        person_id: picked.id,
        instruments: pickedInstruments,
        active: true,
      })) as Musician
      onChange([...musicians, created].sort((a, b) => a.name.localeCompare(b.name, 'es')))
      setPicked(null)
      setQuery('')
      setPickedInstruments([])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo agregar.')
    }
  }

  const toggle = (list: string[], value: string) =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value]

  return (
    <div className="musicians-editor">
      {error && <div className="notice notice--error" role="alert">{error}</div>}

      <form className="musicians-add" onSubmit={add}>
        <h4>Agregar al equipo</h4>
        {picked ? (
          <div className="musicians-add__picked">
            <strong>{picked.name}</strong>
            <button type="button" className="action-button ghost" onClick={() => setPicked(null)}>
              Cambiar
            </button>
          </div>
        ) : (
          <div className="musicians-add__search">
            <input
              className="input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Busca a la persona por nombre"
              aria-label="Buscar persona para agregar al equipo"
            />
            {matches.length > 0 && (
              <ul className="musicians-add__results">
                {matches.map((person) => (
                  <li key={person.id}>
                    <button type="button" onClick={() => setPicked(person)}>
                      {person.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <fieldset className="instrument-chips">
          <legend>¿Qué toca?</legend>
          {instruments.map((instrument) => (
            <label key={instrument} className={`instrument-chip ${pickedInstruments.includes(instrument) ? 'is-on' : ''}`}>
              <input
                type="checkbox"
                checked={pickedInstruments.includes(instrument)}
                onChange={() => setPickedInstruments((current) => toggle(current, instrument))}
              />
              {instrument}
            </label>
          ))}
        </fieldset>
        <button type="submit" className="primary" disabled={!picked || pickedInstruments.length === 0}>
          Agregar
        </button>
      </form>

      {musicians.length === 0 ? (
        <div className="summary-empty">Todavía no hay músicos en el equipo.</div>
      ) : (
        <ul className="musicians-list">
          {musicians.map((musician) => (
            <li key={musician.id} className={musician.active ? '' : 'is-inactive'}>
              <div className="musicians-list__name">
                <strong>{musician.name}</strong>
                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={musician.active}
                    disabled={busyId === musician.id}
                    onChange={(event) => void save(musician, { active: event.target.checked })}
                  />
                  Activo
                </label>
              </div>
              <div className="instrument-chips">
                {instruments.map((instrument) => (
                  <label
                    key={instrument}
                    className={`instrument-chip ${musician.instruments.includes(instrument) ? 'is-on' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={musician.instruments.includes(instrument)}
                      disabled={busyId === musician.id}
                      onChange={() => void save(musician, { instruments: toggle(musician.instruments, instrument) })}
                    />
                    {instrument}
                  </label>
                ))}
              </div>
              <button type="button" className="action-button danger" disabled={busyId === musician.id} onClick={() => void remove(musician)}>
                Quitar
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default BandSchedulePlanner
