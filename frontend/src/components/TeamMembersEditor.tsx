import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import type { Person, Team, TeamMember, TeamRole } from '../types'
import { buildUrl, fetchJson, postJson } from '../services/api'
import { findSameNamePeople, sortPeopleByName } from '../utils/teamMembers'

type TeamMembersEditorProps = {
  team: Team
  members: TeamMember[]
  roles: TeamRole[]
  people: Person[]
  peopleById: Map<number, Person>
  rolesById: Map<number, TeamRole>
  onChanged: () => void
}

type Mode = 'idle' | 'existing' | 'new'

const EMPTY_PERSON = { name: '', email: '', phone: '', gender: '', birth_date: '', marital_status: '' }

/** Lista de integrantes de un equipo, con sumar a alguien (registrado o nuevo) y quitarlo. */
const TeamMembersEditor = ({
  team,
  members,
  roles,
  people,
  peopleById,
  rolesById,
  onChanged,
}: TeamMembersEditorProps) => {
  const [mode, setMode] = useState<Mode>('idle')
  const [search, setSearch] = useState('')
  const [personId, setPersonId] = useState('')
  const [roleId, setRoleId] = useState('')
  const [newPerson, setNewPerson] = useState(EMPTY_PERSON)
  const [confirmRemove, setConfirmRemove] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  const memberIds = useMemo(() => new Set(members.map((member) => member.person_id)), [members])

  const candidates = useMemo(() => {
    const query = search.trim().toLowerCase()
    return sortPeopleByName(people.filter((person) => !memberIds.has(person.id))).filter((person) =>
      query
        ? [person.name, person.email, person.phone].some((value) => value?.toLowerCase().includes(query))
        : true,
    )
  }, [people, memberIds, search])

  const sameName = useMemo(() => findSameNamePeople(people, newPerson.name), [people, newPerson.name])

  const reset = () => {
    setMode('idle')
    setSearch('')
    setPersonId('')
    setRoleId('')
    setNewPerson(EMPTY_PERSON)
    setError(null)
  }

  const addMember = async (id: number) => {
    await postJson(buildUrl('ministries', '/team-members'), {
      person_id: id,
      team_id: team.id,
      role_id: roleId ? Number(roleId) : null,
      estado: 'activo',
    })
  }

  const run = async (action: () => Promise<string>) => {
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      const message = await action()
      reset()
      setDone(message)
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar.')
    } finally {
      setBusy(false)
    }
  }

  const handleAddExisting = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!personId) {
      setError('Elige a la persona que quieres sumar.')
      return
    }
    void run(async () => {
      await addMember(Number(personId))
      return `${peopleById.get(Number(personId))?.name ?? 'La persona'} ya está en ${team.name}.`
    })
  }

  const handleAddNew = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const name = newPerson.name.trim()
    if (!name) {
      setError('Escribe el nombre completo.')
      return
    }
    void run(async () => {
      const created = (await postJson(buildUrl('people', '/people'), {
        name,
        email: newPerson.email.trim() || null,
        phone: newPerson.phone.trim() || null,
        gender: newPerson.gender || null,
        birth_date: newPerson.birth_date || null,
        marital_status: newPerson.marital_status || null,
        status: 'activo',
      })) as Person
      try {
        await addMember(created.id)
      } catch (err) {
        // La persona ya quedó registrada: se avisa para que no la vuelvan a crear.
        onChanged()
        throw new Error(
          `${name} quedó registrada, pero no se pudo sumar al equipo: ${
            err instanceof Error ? err.message : 'error desconocido'
          } Búscala en "Ya está registrada".`,
        )
      }
      return `${name} quedó registrada y ya está en ${team.name}.`
    })
  }

  const handleRemove = (member: TeamMember) => {
    void run(async () => {
      await fetchJson(buildUrl('ministries', `/team-members/${member.id}`), { method: 'DELETE' })
      setConfirmRemove(null)
      return `${peopleById.get(member.person_id)?.name ?? 'La persona'} ya no está en ${team.name}.`
    })
  }

  const roleSelect = (
    <label className="field">
      Rol en el equipo
      <select className="input" value={roleId} onChange={(event) => setRoleId(event.target.value)}>
        <option value="">Sin rol</option>
        {roles.map((role) => (
          <option key={role.id} value={role.id}>
            {role.name}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <div className="team-members">
      {members.length === 0 ? (
        <p className="team-members__empty">Este equipo todavía no tiene integrantes.</p>
      ) : (
        <ul className="team-members__list">
          {members.map((member) => (
            <li key={member.id} className="team-members__item">
              <span className="team-members__name">
                {peopleById.get(member.person_id)?.name ?? 'Persona no encontrada'}
                {member.role_id ? (
                  <span className="team-members__role">{rolesById.get(member.role_id)?.name ?? 'Rol'}</span>
                ) : null}
              </span>
              {confirmRemove === member.id ? (
                <span className="team-members__confirm">
                  ¿Quitar del equipo?
                  <button
                    className="action-button danger"
                    type="button"
                    disabled={busy}
                    onClick={() => handleRemove(member)}
                  >
                    Sí, quitar
                  </button>
                  <button className="action-button ghost" type="button" onClick={() => setConfirmRemove(null)}>
                    No
                  </button>
                </span>
              ) : (
                <button
                  className="action-button ghost"
                  type="button"
                  onClick={() => setConfirmRemove(member.id)}
                  aria-label={`Quitar a ${peopleById.get(member.person_id)?.name ?? 'esta persona'} del equipo`}
                >
                  Quitar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {done && mode === 'idle' && <p className="team-members__done">{done}</p>}

      {mode === 'idle' && (
        <button
          className="action-button"
          type="button"
          onClick={() => {
            setDone(null)
            setMode('existing')
          }}
        >
          + Sumar persona
        </button>
      )}

      {mode !== 'idle' && (
        <div className="team-members__add">
          <div className="team-members__tabs" role="tablist" aria-label="Cómo sumar a la persona">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'existing'}
              className={mode === 'existing' ? 'is-active' : ''}
              onClick={() => {
                setMode('existing')
                setError(null)
              }}
            >
              Ya está registrada
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'new'}
              className={mode === 'new' ? 'is-active' : ''}
              onClick={() => {
                setMode('new')
                setError(null)
              }}
            >
              Persona nueva
            </button>
          </div>

          {mode === 'existing' && (
            <form className="team-members__form" onSubmit={handleAddExisting}>
              <label className="field">
                Buscar
                <input
                  className="input"
                  type="search"
                  placeholder="Nombre, correo o teléfono"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value)
                    setPersonId('')
                  }}
                />
              </label>
              <label className="field">
                Persona ({candidates.length})
                <select
                  className="input"
                  value={personId}
                  onChange={(event) => setPersonId(event.target.value)}
                  required
                >
                  <option value="">Elige una persona</option>
                  {candidates.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name}
                      {person.email ? ` · ${person.email}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              {candidates.length === 0 && (
                <p className="team-members__hint">
                  No aparece nadie con ese dato. Si no está registrada, usa <strong>Persona nueva</strong>.
                </p>
              )}
              {roleSelect}
              <div className="team-members__actions">
                <button className="action-button" type="submit" disabled={busy}>
                  {busy ? 'Guardando…' : 'Sumar al equipo'}
                </button>
                <button className="action-button ghost" type="button" onClick={reset} disabled={busy}>
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {mode === 'new' && (
            <form className="team-members__form" onSubmit={handleAddNew}>
              <label className="field">
                Nombre completo *
                <input
                  className="input"
                  value={newPerson.name}
                  onChange={(event) => setNewPerson({ ...newPerson, name: event.target.value })}
                  required
                />
              </label>
              {sameName.length > 0 && (
                <div className="team-members__hint team-members__hint--warn">
                  Ya hay alguien registrado con ese nombre.
                  {sameName.map((person) =>
                    memberIds.has(person.id) ? (
                      <span key={person.id}> {person.name} ya está en este equipo.</span>
                    ) : (
                      <button
                        key={person.id}
                        type="button"
                        className="action-button ghost"
                        onClick={() => {
                          setMode('existing')
                          setSearch(person.name)
                          setPersonId(String(person.id))
                          setNewPerson(EMPTY_PERSON)
                        }}
                      >
                        Usar a {person.name}
                        {person.email ? ` (${person.email})` : ''}
                      </button>
                    ),
                  )}
                </div>
              )}
              <div className="team-members__row">
                <label className="field">
                  Correo
                  <input
                    className="input"
                    type="email"
                    value={newPerson.email}
                    onChange={(event) => setNewPerson({ ...newPerson, email: event.target.value })}
                  />
                </label>
                <label className="field">
                  Teléfono
                  <input
                    className="input"
                    type="tel"
                    value={newPerson.phone}
                    onChange={(event) => setNewPerson({ ...newPerson, phone: event.target.value })}
                  />
                </label>
              </div>
              <div className="team-members__row">
                <label className="field">
                  Sexo
                  <select
                    className="input"
                    value={newPerson.gender}
                    onChange={(event) => setNewPerson({ ...newPerson, gender: event.target.value })}
                  >
                    <option value="">Sin dato</option>
                    <option value="femenino">Femenino</option>
                    <option value="masculino">Masculino</option>
                  </select>
                </label>
                <label className="field">
                  Fecha de nacimiento
                  <input
                    className="input"
                    type="date"
                    value={newPerson.birth_date}
                    onChange={(event) => setNewPerson({ ...newPerson, birth_date: event.target.value })}
                  />
                </label>
                <label className="field">
                  Estado civil
                  <select
                    className="input"
                    value={newPerson.marital_status}
                    onChange={(event) => setNewPerson({ ...newPerson, marital_status: event.target.value })}
                  >
                    <option value="">Sin dato</option>
                    <option value="soltero">Soltero/a</option>
                    <option value="casado">Casado/a</option>
                    <option value="union_libre">Unión libre</option>
                    <option value="viudo">Viudo/a</option>
                  </select>
                </label>
              </div>
              {roleSelect}
              <div className="team-members__actions">
                <button className="action-button" type="submit" disabled={busy}>
                  {busy ? 'Guardando…' : 'Registrar y sumar al equipo'}
                </button>
                <button className="action-button ghost" type="button" onClick={reset} disabled={busy}>
                  Cancelar
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {error && (
        <p className="team-members__error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

export default TeamMembersEditor
