// Turnos de voluntarios (administración): para cada evento, qué roles hacen falta, a qué hora
// y quién sirve en cada uno. Una persona no puede tener dos turnos a la misma hora; cada
// voluntario ve sus turnos en "Mi agenda".
import { confirmAction } from '../utils/confirm'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import Panel from './Panel'
import { buildUrl, fetchJson, postJson } from '../services/api'
import type { Event, Person, Shift, ShiftAssignment } from '../types'
import { dateKeyOf, formatShortDate, relativeDayLabel, timeOf, toLocalDateKey } from '../utils/calendar'
import {
  ASSIGNMENT_LABELS,
  ASSIGNMENT_STATES,
  busyPeopleFor,
  coverageOf,
  defaultShiftTimes,
  stateOf,
  type AssignmentState,
} from '../utils/shifts'

type VolunteerRole = { id: number; name: string; description?: string | null }

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

const url = (path: string) => buildUrl('volunteers', path)

const sendJson = (path: string, method: 'PUT' | 'DELETE', payload?: unknown) =>
  fetchJson(url(path), {
    method,
    headers: payload ? { 'Content-Type': 'application/json' } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
  })

const eventLabel = (event: Event, todayKey: string) => {
  const key = dateKeyOf(event.date)
  const relative = key ? relativeDayLabel(key, todayKey) : null
  const time = timeOf(event.date)
  return `${key ? formatShortDate(key) : 'Sin fecha'}${time ? ` ${time}` : ''}${relative ? ` (${relative})` : ''} · ${event.name}`
}

type ShiftCardProps = {
  shift: Shift
  roleName: string
  assignments: ShiftAssignment[]
  allShifts: Shift[]
  allAssignments: ShiftAssignment[]
  roleNames: Map<number, string>
  people: Person[]
  peopleById: Map<number, Person>
  busy: boolean
  onAssign: (shift: Shift, person: Person) => Promise<void>
  onChangeState: (assignment: ShiftAssignment, state: AssignmentState) => Promise<void>
  onUnassign: (assignment: ShiftAssignment) => Promise<void>
  onDelete: (shift: Shift) => Promise<void>
}

const ShiftCard = ({
  shift,
  roleName,
  assignments,
  allShifts,
  allAssignments,
  roleNames,
  people,
  peopleById,
  busy,
  onAssign,
  onChangeState,
  onUnassign,
  onDelete,
}: ShiftCardProps) => {
  const [query, setQuery] = useState('')
  const active = assignments.filter((item) => stateOf(item) !== 'cancelado')

  // Para asignar: quien no está ya en el turno; quien sirve a esa hora aparece, pero bloqueado.
  const candidates = useMemo(() => {
    const needle = normalize(query.trim())
    if (needle.length < 2) return []
    const assignedIds = new Set(assignments.map((item) => item.person_id))
    const occupied = busyPeopleFor(shift, allShifts, allAssignments)
    return people
      .filter((person) => !assignedIds.has(person.id) && normalize(person.name).includes(needle))
      .slice(0, 6)
      .map((person) => ({ person, clash: occupied.get(person.id) }))
  }, [query, people, shift, allShifts, allAssignments, assignments])

  return (
    <li className={`shift-card ${active.length === 0 ? 'is-uncovered' : ''}`}>
      <div className="shift-card__head">
        <div>
          <strong>{roleName}</strong>
          <span className="agenda-time">
            {timeOf(shift.inicio) || '--:--'}
            {shift.fin ? `–${timeOf(shift.fin)}` : ''}
          </span>
        </div>
        <button
          type="button"
          className="action-button ghost"
          disabled={busy}
          onClick={() => void onDelete(shift)}
          aria-label={`Eliminar el turno de ${roleName}`}
        >
          Eliminar
        </button>
      </div>

      {assignments.length === 0 ? (
        <p className="shift-card__empty">Nadie asignado todavía.</p>
      ) : (
        <ul className="invitees-list">
          {assignments.map((assignment) => {
            const person = peopleById.get(assignment.person_id)
            const state = stateOf(assignment)
            return (
              <li key={assignment.id} className={`invitees-row ${state === 'cancelado' ? 'is-cancelled' : ''}`}>
                <div className="invitees-row__main">
                  <strong>{person?.name ?? `Persona ${assignment.person_id}`}</strong>
                  {person?.phone && <span className="demo-meta">{person.phone}</span>}
                </div>
                <select
                  className={`input shift-state shift-state--${state}`}
                  value={state}
                  disabled={busy}
                  aria-label={`Estado de ${person?.name ?? 'la persona'}`}
                  onChange={(event) => void onChangeState(assignment, event.target.value as AssignmentState)}
                >
                  {ASSIGNMENT_STATES.map((option) => (
                    <option key={option} value={option}>
                      {ASSIGNMENT_LABELS[option]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="action-button ghost"
                  disabled={busy}
                  onClick={() => void onUnassign(assignment)}
                  aria-label={`Quitar a ${person?.name ?? 'la persona'} del turno`}
                  title="Quitar del turno"
                >
                  Quitar
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <input
        className="input"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Asignar: escribe un nombre"
        aria-label={`Buscar persona para ${roleName}`}
        disabled={busy}
      />
      {query.trim().length >= 2 && (
        <ul className="invitees-list" aria-label="Personas para asignar">
          {candidates.length === 0 ? (
            <li className="invitees-row demo-meta">No hay otra persona con ese nombre (o ya está en el turno).</li>
          ) : (
            candidates.map(({ person, clash }) => (
              <li key={person.id} className="invitees-row">
                <div className="invitees-row__main">
                  <strong>{person.name}</strong>
                  {clash && (
                    <span className="demo-meta">
                      Ya sirve a esa hora: {roleNames.get(clash.role_id) ?? 'otro turno'}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="action-button"
                  disabled={busy || Boolean(clash)}
                  onClick={async () => {
                    await onAssign(shift, person)
                    setQuery('')
                  }}
                >
                  Asignar
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </li>
  )
}

const VolunteerShiftsPanel = () => {
  const [events, setEvents] = useState<Event[]>([])
  const [roles, setRoles] = useState<VolunteerRole[]>([])
  const [shifts, setShifts] = useState<Shift[]>([])
  const [assignments, setAssignments] = useState<ShiftAssignment[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [showPast, setShowPast] = useState(false)
  const [eventId, setEventId] = useState<number | null>(null)
  const [form, setForm] = useState({ roleId: '', newRole: '', start: '', end: '' })
  // El formulario de turno nuevo queda plegado hasta que se pide.
  const [addOpen, setAddOpen] = useState(false)

  const todayKey = toLocalDateKey(new Date())

  const load = useCallback(async () => {
    setError('')
    try {
      const [eventList, roleList, shiftList, assignmentList, peopleList] = await Promise.all([
        fetchJson<Event[]>(buildUrl('events', '/events')),
        fetchJson<VolunteerRole[]>(url('/volunteer-roles')),
        fetchJson<Shift[]>(url('/shifts')),
        fetchJson<ShiftAssignment[]>(url('/shift-assignments')),
        fetchJson<Person[]>(buildUrl('people', '/people')),
      ])
      setEvents(eventList)
      setRoles([...roleList].sort((a, b) => a.name.localeCompare(b.name, 'es')))
      setShifts(shiftList)
      setAssignments(assignmentList)
      setPeople([...peopleList].sort((a, b) => a.name.localeCompare(b.name, 'es')))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar los turnos.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const sortedEvents = useMemo(() => {
    const dated = events.filter((event) => event.date)
    const upcoming = dated
      .filter((event) => dateKeyOf(event.date) >= todayKey)
      .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
    const past = dated
      .filter((event) => dateKeyOf(event.date) < todayKey)
      .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
    return showPast ? past : upcoming
  }, [events, showPast, todayKey])

  // Al cargar o al cambiar entre próximos y pasados, se elige el primero de la lista.
  useEffect(() => {
    if (!sortedEvents.some((event) => event.id === eventId)) {
      setEventId(sortedEvents[0]?.id ?? null)
    }
  }, [sortedEvents, eventId])

  const event = events.find((item) => item.id === eventId) ?? null

  // Horario sugerido para el formulario cada vez que se cambia de evento.
  useEffect(() => {
    const times = defaultShiftTimes(event?.date)
    setForm((prev) => ({ ...prev, start: times.start, end: times.end }))
    setStatus('')
  }, [event?.id, event?.date])

  const roleNames = useMemo(() => new Map(roles.map((role) => [role.id, role.name])), [roles])
  const peopleById = useMemo(() => new Map(people.map((person) => [person.id, person])), [people])
  const eventShifts = useMemo(
    () =>
      shifts
        .filter((shift) => shift.event_id === eventId)
        .sort((a, b) => (a.inicio ?? '').localeCompare(b.inicio ?? '') || a.id - b.id),
    [shifts, eventId],
  )
  const eventShiftIds = useMemo(() => new Set(eventShifts.map((shift) => shift.id)), [eventShifts])
  const eventAssignments = useMemo(
    () => assignments.filter((item) => eventShiftIds.has(item.shift_id)),
    [assignments, eventShiftIds],
  )
  const coverage = coverageOf(eventShifts, eventAssignments)

  const run = async (action: () => Promise<void>, done?: string) => {
    setBusy(true)
    setStatus('')
    setError('')
    try {
      await action()
      await load()
      if (done) setStatus(done)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el cambio.')
    } finally {
      setBusy(false)
    }
  }

  const addShift = (submit: FormEvent) => {
    submit.preventDefault()
    if (!event) return
    const day = dateKeyOf(event.date)
    if (!form.start || !form.end || form.start >= form.end) {
      setError('El turno debe empezar antes de terminar.')
      return
    }
    void run(async () => {
      let roleId = Number(form.roleId)
      const newRole = form.newRole.trim()
      if (form.roleId === 'nuevo') {
        if (!newRole) throw new Error('Escribe el nombre del rol nuevo.')
        const existing = roles.find((role) => normalize(role.name) === normalize(newRole))
        roleId = existing
          ? existing.id
          : ((await postJson(url('/volunteer-roles'), { name: newRole })) as VolunteerRole).id
      }
      if (!roleId) throw new Error('Elige el rol del turno.')
      await postJson(url('/shifts'), {
        event_id: event.id,
        role_id: roleId,
        inicio: `${day}T${form.start}`,
        fin: `${day}T${form.end}`,
      })
      setForm((prev) => ({ ...prev, roleId: '', newRole: '' }))
      setAddOpen(false)
    }, 'Turno agregado. Ahora asigna a quién sirve.')
  }

  const assign = (shift: Shift, person: Person) =>
    run(
      async () => {
        await postJson(url('/shift-assignments'), { shift_id: shift.id, person_id: person.id, estado: 'pendiente' })
      },
      `${person.name} quedó en el turno de ${roleNames.get(shift.role_id) ?? 'servicio'}. Lo ve en su agenda.`,
    )

  const changeState = (assignment: ShiftAssignment, state: AssignmentState) =>
    run(async () => {
      await sendJson(`/shift-assignments/${assignment.id}`, 'PUT', {
        shift_id: assignment.shift_id,
        person_id: assignment.person_id,
        estado: state,
      })
    })

  const unassign = (assignment: ShiftAssignment) =>
    run(async () => {
      await sendJson(`/shift-assignments/${assignment.id}`, 'DELETE')
    }, 'Persona quitada del turno.')

  const deleteShift = async (shift: Shift) => {
    const name = roleNames.get(shift.role_id) ?? 'este rol'
    const count = assignments.filter((item) => item.shift_id === shift.id).length
    const warning = count > 0 ? ` y sus ${count} ${count === 1 ? 'asignación' : 'asignaciones'}` : ''
    if (!(await confirmAction(`¿Eliminar el turno de ${name}${warning}?`, 'Eliminar'))) return
    await run(async () => {
      await sendJson(`/shifts/${shift.id}`, 'DELETE')
    }, 'Turno eliminado.')
  }

  if (loading) return <div className="loading">Cargando turnos…</div>

  return (
    <Panel title="Turnos de voluntarios" subtitle="Quién sirve en cada evento, en qué rol y a qué hora.">
      <div className="shifts-toolbar">
        <label className="field shifts-event-picker">
          <span>Evento</span>
          <select
            className="input"
            value={eventId ?? ''}
            onChange={(change) => setEventId(Number(change.target.value) || null)}
            disabled={sortedEvents.length === 0}
          >
            {sortedEvents.length === 0 && <option value="">No hay eventos</option>}
            {sortedEvents.map((item) => (
              <option key={item.id} value={item.id}>
                {eventLabel(item, todayKey)}
              </option>
            ))}
          </select>
        </label>
        <div className="agenda-tabs" role="tablist" aria-label="Eventos próximos o pasados">
          <button type="button" className={!showPast ? 'is-active' : ''} onClick={() => setShowPast(false)}>
            Próximos
          </button>
          <button type="button" className={showPast ? 'is-active' : ''} onClick={() => setShowPast(true)}>
            Pasados
          </button>
        </div>
      </div>

      {error && (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      )}
      {status && (
        <p className="notice notice--success" role="status">
          {status}
        </p>
      )}

      {event && (
        <>
          <div className="shifts-stats" aria-label="Resumen del evento">
            <span>
              <strong>{coverage.shifts}</strong> {coverage.shifts === 1 ? 'turno' : 'turnos'}
            </span>
            <span>
              <strong>{coverage.people}</strong> {coverage.people === 1 ? 'persona' : 'personas'}
            </span>
            <span className={coverage.pending > 0 ? 'is-warning' : ''}>
              <strong>{coverage.pending}</strong> por confirmar
            </span>
            <span className={coverage.uncovered > 0 ? 'is-danger' : ''}>
              <strong>{coverage.uncovered}</strong> sin cubrir
            </span>
          </div>

          {eventShifts.length === 0 ? (
            <div className="summary-empty">Este evento todavía no tiene turnos. Toca «+ Agregar turno» para crear el primero.</div>
          ) : (
            <ul className="shifts-grid">
              {eventShifts.map((shift) => (
                <ShiftCard
                  key={shift.id}
                  shift={shift}
                  roleName={roleNames.get(shift.role_id) ?? 'Rol'}
                  assignments={eventAssignments.filter((item) => item.shift_id === shift.id)}
                  allShifts={shifts}
                  allAssignments={assignments}
                  roleNames={roleNames}
                  people={people}
                  peopleById={peopleById}
                  busy={busy}
                  onAssign={assign}
                  onChangeState={changeState}
                  onUnassign={unassign}
                  onDelete={deleteShift}
                />
              ))}
            </ul>
          )}

          {!addOpen ? (
            <div className="panel-actions">
              <button type="button" className="primary" onClick={() => setAddOpen(true)}>
                + Agregar turno
              </button>
            </div>
          ) : (
          <form className="shifts-add" onSubmit={addShift}>
            <h4>Nuevo turno</h4>
            <label className="field">
              <span>Rol</span>
              <select
                className="input"
                value={form.roleId}
                onChange={(change) => setForm((prev) => ({ ...prev, roleId: change.target.value }))}
                required
              >
                <option value="">Elige un rol</option>
                {roles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
                <option value="nuevo">+ Rol nuevo…</option>
              </select>
            </label>
            {form.roleId === 'nuevo' && (
              <label className="field">
                <span>Nombre del rol</span>
                <input
                  className="input"
                  value={form.newRole}
                  onChange={(change) => setForm((prev) => ({ ...prev, newRole: change.target.value }))}
                  placeholder="Por ejemplo: Bienvenida"
                  required
                />
              </label>
            )}
            <label className="field">
              <span>Desde</span>
              <input
                className="input"
                type="time"
                value={form.start}
                onChange={(change) => setForm((prev) => ({ ...prev, start: change.target.value }))}
                required
              />
            </label>
            <label className="field">
              <span>Hasta</span>
              <input
                className="input"
                type="time"
                value={form.end}
                onChange={(change) => setForm((prev) => ({ ...prev, end: change.target.value }))}
                required
              />
            </label>
            <div className="panel-actions">
              <button type="submit" className="primary" disabled={busy}>
                {busy ? 'Guardando…' : 'Guardar turno'}
              </button>
              <button type="button" className="action-button ghost" onClick={() => setAddOpen(false)}>
                Cancelar
              </button>
            </div>
            <p className="field-hint">El turno es el {formatShortDate(dateKeyOf(event.date))}, el día del evento.</p>
          </form>
          )}
        </>
      )}
    </Panel>
  )
}

export default VolunteerShiftsPanel
