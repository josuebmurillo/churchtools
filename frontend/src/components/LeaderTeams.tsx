// "Mis equipos" en la app de Voluntarios. Muestra los equipos de la persona y su rol en cada uno.
// En los que lidera (rol Líder o Coordinador) crea eventos para el equipo, ve quién confirmó y
// cambia el rol de los integrantes, sin entrar a Administración.
import { confirmAction } from '../utils/confirm'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import FormDialog from './FormDialog'
import { dateKeyOf, formatShortDate, timeOf, toLocalDateKey } from '../utils/calendar'
import {
  createTeamEvent,
  deleteTeamEvent,
  fetchTeamEvents,
  fetchTeamRoster,
  setMemberRole,
  type MyTeam,
  type TeamEvent,
  type TeamRoster,
} from '../services/volunteer'

type Props = { teams: MyTeam[]; personId: number | null }

const emptyEvent = (teamId = '') => ({ team_id: teamId, name: '', date: '', time: '', note: '' })

const LeaderTeams = ({ teams, personId }: Props) => {
  const led = teams.filter((team) => team.leads)
  const [events, setEvents] = useState<TeamEvent[]>([])
  const [error, setError] = useState('')
  const [eventForm, setEventForm] = useState<ReturnType<typeof emptyEvent> | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [roster, setRoster] = useState<TeamRoster | null>(null)
  const [rosterBusy, setRosterBusy] = useState<number | null>(null)

  const loadEvents = useCallback(async () => {
    if (!led.length) return
    try {
      setEvents(await fetchTeamEvents())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar los eventos de tus equipos.')
    }
  }, [led.length])

  useEffect(() => {
    void loadEvents()
  }, [loadEvents])

  const submitEvent = async (submit: FormEvent) => {
    submit.preventDefault()
    if (!eventForm) return
    setSaving(true)
    setFormError('')
    try {
      const created = await createTeamEvent({
        team_id: Number(eventForm.team_id),
        name: eventForm.name,
        date: eventForm.date,
        time: eventForm.time || undefined,
        note: eventForm.note || undefined,
      })
      setEvents((current) => [...current, created].sort((a, b) => a.date.localeCompare(b.date)))
      setEventForm(null)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo crear el evento.')
    } finally {
      setSaving(false)
    }
  }

  const removeEvent = async (event: TeamEvent) => {
    if (!(await confirmAction(`¿Borrar «${event.name}»? Desaparece de la agenda de tu equipo.`, 'Borrar'))) return
    try {
      await deleteTeamEvent(event.id)
      setEvents((current) => current.filter((item) => item.id !== event.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo borrar el evento.')
    }
  }

  const openRoster = async (team: MyTeam) => {
    setError('')
    try {
      setRoster(await fetchTeamRoster(team.team_id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el equipo.')
    }
  }

  const changeRole = async (memberId: number, roleId: string) => {
    if (!roster) return
    setRosterBusy(memberId)
    try {
      setRoster(await setMemberRole(roster.team_id, memberId, roleId ? Number(roleId) : null))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar el rol.')
    } finally {
      setRosterBusy(null)
    }
  }

  return (
    <section className="module-panel agenda">
      <header className="agenda-header volunteer-header">
        <div>
          <span className="kicker">Voluntarios</span>
          <h2>Mis equipos</h2>
          <p>
            {led.length
              ? 'En los equipos que lideras puedes crear eventos y ajustar los roles.'
              : 'Los equipos en los que sirves y tu rol en cada uno.'}
          </p>
        </div>
        {led.length > 0 && (
          <button type="button" className="primary" onClick={() => setEventForm(emptyEvent(led.length === 1 ? String(led[0].team_id) : ''))}>
            + Nuevo evento
          </button>
        )}
      </header>

      {error && (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      )}

      {teams.length === 0 ? (
        <div className="summary-empty">Todavía no estás en ningún equipo.</div>
      ) : (
        <ul className="volunteer-list volunteer-list--teams">
          {teams.map((team) => (
            <li key={team.team_id} className="volunteer-card">
              <div className="volunteer-card__head">
                <strong>{team.team_name}</strong>
                <span className={`volunteer-tag ${team.leads ? 'is-leader' : ''}`}>{team.role ?? 'Integrante'}</span>
              </div>
              {team.ministry_name && <small>{team.ministry_name}</small>}
              {team.leads && (
                <div className="panel-actions">
                  <button type="button" className="action-button" onClick={() => setEventForm(emptyEvent(String(team.team_id)))}>
                    + Evento
                  </button>
                  <button type="button" className="action-button ghost" onClick={() => void openRoster(team)}>
                    Roles del equipo
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {led.length > 0 && (
        <>
          <h3 className="volunteer-subtitle">Próximos eventos de tus equipos</h3>
          {events.length === 0 ? (
            <div className="summary-empty">No hay eventos próximos. Crea uno con «+ Nuevo evento».</div>
          ) : (
            <ul className="volunteer-list">
              {events.map((event) => (
                <li key={event.id} className="volunteer-card">
                  <div className="volunteer-card__head">
                    <strong>{event.name}</strong>
                    <span className="volunteer-tag">{event.team_name}</span>
                  </div>
                  <small>
                    {formatShortDate(dateKeyOf(event.date))}
                    {timeOf(event.date) && timeOf(event.date) !== '00:00' ? ` · ${timeOf(event.date)}` : ''}
                  </small>
                  {event.note && <p className="volunteer-card__body">{event.note}</p>}
                  <div className="volunteer-card__foot">
                    <small>
                      {event.counts.confirmado} de {event.counts.invitados} confirmaron
                      {event.counts.tal_vez ? ` · ${event.counts.tal_vez} tal vez` : ''}
                      {event.counts.no_asiste ? ` · ${event.counts.no_asiste} no podrán` : ''}
                    </small>
                    <button type="button" className="action-button danger" onClick={() => void removeEvent(event)}>
                      Borrar
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {eventForm && (
        <FormDialog
          title="Nuevo evento del equipo"
          hint="Aparece en la agenda de todo el equipo para que confirmen si van."
          onClose={() => setEventForm(null)}
        >
          <form className="form" onSubmit={submitEvent}>
            {formError && (
              <p className="notice notice--error" role="alert">
                {formError}
              </p>
            )}
            {led.length > 1 && (
              <label className="field">
                Equipo
                <select
                  className="input"
                  value={eventForm.team_id}
                  onChange={(event) => setEventForm({ ...eventForm, team_id: event.target.value })}
                  required
                >
                  <option value="">Elige el equipo</option>
                  {led.map((team) => (
                    <option key={team.team_id} value={team.team_id}>
                      {team.team_name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="field">
              Nombre
              <input
                className="input"
                value={eventForm.name}
                onChange={(event) => setEventForm({ ...eventForm, name: event.target.value })}
                placeholder="Ej: Reunión del equipo"
                maxLength={120}
                required
              />
            </label>
            <div className="form-row">
              <label className="field">
                Fecha
                <input
                  className="input"
                  type="date"
                  min={toLocalDateKey(new Date())}
                  value={eventForm.date}
                  onChange={(event) => setEventForm({ ...eventForm, date: event.target.value })}
                  required
                />
              </label>
              <label className="field">
                Hora (opcional)
                <input
                  className="input"
                  type="time"
                  value={eventForm.time}
                  onChange={(event) => setEventForm({ ...eventForm, time: event.target.value })}
                />
              </label>
            </div>
            <label className="field">
              Nota (opcional)
              <input
                className="input"
                value={eventForm.note}
                onChange={(event) => setEventForm({ ...eventForm, note: event.target.value })}
                placeholder="Ej: Traer biblia y cuaderno"
                maxLength={300}
              />
            </label>
            <div className="panel-actions">
              <button type="submit" className="primary" disabled={saving || !eventForm.team_id}>
                {saving ? 'Creando…' : 'Crear evento'}
              </button>
              <button type="button" className="action-button ghost" onClick={() => setEventForm(null)}>
                Cancelar
              </button>
            </div>
          </form>
        </FormDialog>
      )}

      {roster && (
        <FormDialog
          title={`Roles de ${roster.team_name}`}
          hint="Cada cambio se guarda al instante. Tu propio rol lo cambia otro líder o Administración."
          onClose={() => setRoster(null)}
        >
          <ul className="volunteer-roster">
            {roster.members.map((member) => (
              <li key={member.member_id}>
                <span>{member.name}</span>
                <select
                  className="input"
                  aria-label={`Rol de ${member.name}`}
                  value={member.role_id ?? ''}
                  disabled={member.person_id === personId || rosterBusy === member.member_id}
                  onChange={(event) => void changeRole(member.member_id, event.target.value)}
                >
                  <option value="">Sin rol</option>
                  {roster.roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        </FormDialog>
      )}
    </section>
  )
}

export default LeaderTeams
