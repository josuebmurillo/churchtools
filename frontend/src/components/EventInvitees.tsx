// Invitados de un evento: quién está invitado (por su equipo, su ministerio, toda la iglesia o
// una invitación individual), qué respondió, y sumar o quitar personas sueltas.
import { confirmAction } from '../utils/confirm'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Person } from '../types'
import {
  RSVP_ADMIN_LABELS,
  addGuest,
  fetchInvitees,
  removeGuest,
  type InviteeList,
  type RsvpStatus,
} from '../services/agenda'

type Filter = RsvpStatus | 'sin_respuesta' | 'todos'

const FILTERS: Filter[] = ['todos', 'confirmado', 'tal_vez', 'no_asiste', 'sin_respuesta']

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

const EventInvitees = ({ eventId, people }: { eventId: number; people: Person[] }) => {
  const [data, setData] = useState<InviteeList | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<Filter>('todos')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await fetchInvitees(eventId))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar la lista de invitados.')
    } finally {
      setLoading(false)
    }
  }, [eventId])

  useEffect(() => {
    setFilter('todos')
    setSearch('')
    setQuery('')
    setStatus('')
    void load()
  }, [load])

  const invitedIds = useMemo(() => new Set(data?.invitees.map((item) => item.person_id) ?? []), [data])

  // Para invitar: personas que todavía no están en la lista.
  const candidates = useMemo(() => {
    const needle = normalize(query.trim())
    if (needle.length < 2) return []
    return people
      .filter((person) => !invitedIds.has(person.id) && normalize(person.name).includes(needle))
      .slice(0, 8)
  }, [people, query, invitedIds])

  const visible = useMemo(() => {
    const needle = normalize(search.trim())
    return (data?.invitees ?? []).filter((item) => {
      if (filter !== 'todos' && (item.rsvp ?? 'sin_respuesta') !== filter) return false
      return !needle || normalize(item.name).includes(needle)
    })
  }, [data, filter, search])

  const invite = async (person: Person) => {
    setBusy(true)
    setStatus('')
    try {
      setData(await addGuest(eventId, person.id))
      setQuery('')
      setStatus(`${person.name} quedó invitado. Ya lo ve en su agenda.`)
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'No se pudo invitar.')
    } finally {
      setBusy(false)
    }
  }

  const uninvite = async (personId: number, name: string) => {
    if (!(await confirmAction(`¿Quitar la invitación individual de ${name}?`, 'Quitar'))) return
    setBusy(true)
    setStatus('')
    try {
      setData(await removeGuest(eventId, personId))
      setStatus(`Se quitó la invitación de ${name}.`)
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'No se pudo quitar la invitación.')
    } finally {
      setBusy(false)
    }
  }

  if (loading && !data) return <div className="loading">Cargando invitados…</div>
  if (error && !data) {
    return (
      <div className="invitees">
        <p className="notice notice--error">{error}</p>
        <button type="button" className="action-button" onClick={() => void load()}>
          Reintentar
        </button>
      </div>
    )
  }
  if (!data) return null

  return (
    <div className="invitees">
      <p className="demo-meta">
        Dirigido a <strong>{data.audience_label}</strong> · {data.total}{' '}
        {data.total === 1 ? 'persona invitada' : 'personas invitadas'}
      </p>

      <div className="invitees-summary" role="group" aria-label="Filtrar por respuesta">
        {FILTERS.map((key) => {
          const count = key === 'todos' ? data.total : data.counts[key]
          const label = key === 'todos' ? 'Todos' : RSVP_ADMIN_LABELS[key]
          return (
            <button
              key={key}
              type="button"
              className={`invitees-chip ${filter === key ? 'is-active' : ''}`}
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {label} · {count}
            </button>
          )
        })}
      </div>

      <div className="invitees-add">
        <input
          className="input"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Invitar a alguien que no es del grupo: escribe su nombre"
          aria-label="Buscar persona para invitar"
          disabled={busy}
        />
      </div>
      {query.trim().length >= 2 && (
        <ul className="invitees-list" aria-label="Personas para invitar">
          {candidates.length === 0 ? (
            <li className="invitees-row demo-meta">No hay otra persona con ese nombre (o ya está invitada).</li>
          ) : (
            candidates.map((person) => (
              <li key={person.id} className="invitees-row">
                <div className="invitees-row__main">
                  <strong>{person.name}</strong>
                  {person.email && <span className="demo-meta">{person.email}</span>}
                </div>
                <button type="button" className="action-button" disabled={busy} onClick={() => void invite(person)}>
                  Invitar
                </button>
              </li>
            ))
          )}
        </ul>
      )}

      {status && <p className="notice" role="status">{status}</p>}

      {data.total > 8 && (
        <input
          className="input"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Buscar en la lista de invitados"
          aria-label="Buscar invitado"
        />
      )}

      {visible.length === 0 ? (
        <div className="summary-empty">
          {data.total === 0 ? 'Nadie está invitado todavía.' : 'Nadie coincide con el filtro.'}
        </div>
      ) : (
        <ul className="invitees-list">
          {visible.map((item) => (
            <li key={item.person_id} className="invitees-row">
              <div className="invitees-row__main">
                <strong>{item.name}</strong>
                <span className="demo-meta">
                  {item.reasons.join(' · ')}
                  {item.rsvp_note ? ` · «${item.rsvp_note}»` : ''}
                </span>
              </div>
              <span className={`rsvp-badge rsvp-badge--${item.rsvp ?? 'sin_respuesta'}`}>
                {RSVP_ADMIN_LABELS[item.rsvp ?? 'sin_respuesta']}
              </span>
              {item.individual && (
                <button
                  type="button"
                  className="action-button ghost"
                  disabled={busy}
                  onClick={() => void uninvite(item.person_id, item.name)}
                  aria-label={`Quitar la invitación de ${item.name}`}
                  title="Quitar invitación individual"
                >
                  Quitar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default EventInvitees
