// Comunicados en la app de Voluntarios: los que le tocan a la persona (generales, de sus equipos y
// ministerios). Quien lidera un equipo publica aquí para su equipo, sin entrar a Administración.
import { confirmAction } from '../utils/confirm'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import FormDialog from './FormDialog'
import { dateKeyOf, formatShortDate } from '../utils/calendar'
import {
  createTeamAnnouncement,
  deleteTeamAnnouncement,
  fetchMyAnnouncements,
  type MyAnnouncement,
  type MyTeam,
} from '../services/volunteer'

const AUDIENCE_LABELS: Record<string, string> = {
  all: 'Para toda la iglesia',
  members: 'Para miembros',
  volunteers: 'Para voluntarios',
  leaders: 'Para líderes',
  ministry: 'Para tu ministerio',
}

const VolunteerAnnouncements = ({ ledTeams }: { ledTeams: MyTeam[] }) => {
  const [items, setItems] = useState<MyAnnouncement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ team_id: '', title: '', content: '' })
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setItems(await fetchMyAnnouncements())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar los comunicados.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const openNew = () => {
    setForm({ team_id: ledTeams.length === 1 ? String(ledTeams[0].team_id) : '', title: '', content: '' })
    setFormError('')
    setOpen(true)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setFormError('')
    try {
      const created = await createTeamAnnouncement({
        team_id: Number(form.team_id),
        title: form.title,
        content: form.content,
      })
      setItems((current) => [created, ...current])
      setOpen(false)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo publicar.')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (item: MyAnnouncement) => {
    if (!(await confirmAction(`¿Borrar el comunicado «${item.title}»?`, 'Borrar'))) return
    try {
      await deleteTeamAnnouncement(item.id)
      setItems((current) => current.filter((row) => row.id !== item.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo borrar.')
    }
  }

  return (
    <section className="module-panel agenda">
      <header className="agenda-header volunteer-header">
        <div>
          <span className="kicker">Voluntarios</span>
          <h2>Comunicados</h2>
          <p>Avisos de la iglesia, de tus equipos y de tus ministerios.</p>
        </div>
        {ledTeams.length > 0 && (
          <button type="button" className="primary" onClick={openNew}>
            + Nuevo comunicado
          </button>
        )}
      </header>

      {error && (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <div className="loading">Cargando comunicados…</div>
      ) : items.length === 0 ? (
        <div className="summary-empty">No hay comunicados para ti por ahora.</div>
      ) : (
        <ul className="volunteer-list">
          {items.map((item) => (
            <li key={item.id} className="volunteer-card">
              <div className="volunteer-card__head">
                <strong>{item.title}</strong>
                <span className="volunteer-tag">
                  {item.team_name ?? AUDIENCE_LABELS[item.audience] ?? 'Comunicado'}
                </span>
              </div>
              <p className="volunteer-card__body">{item.content}</p>
              <div className="volunteer-card__foot">
                <small>{item.published_at ? formatShortDate(dateKeyOf(item.published_at)) : ''}</small>
                {item.can_delete && (
                  <button type="button" className="action-button danger" onClick={() => void remove(item)}>
                    Borrar
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <FormDialog title="Nuevo comunicado" hint="Lo ven las personas del equipo que elijas." onClose={() => setOpen(false)}>
          <form className="form" onSubmit={submit}>
            {formError && (
              <p className="notice notice--error" role="alert">
                {formError}
              </p>
            )}
            {ledTeams.length > 1 && (
              <label className="field">
                Equipo
                <select
                  className="input"
                  value={form.team_id}
                  onChange={(event) => setForm({ ...form, team_id: event.target.value })}
                  required
                >
                  <option value="">Elige el equipo</option>
                  {ledTeams.map((team) => (
                    <option key={team.team_id} value={team.team_id}>
                      {team.team_name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="field">
              Título
              <input
                className="input"
                value={form.title}
                onChange={(event) => setForm({ ...form, title: event.target.value })}
                maxLength={120}
                required
              />
            </label>
            <label className="field">
              Mensaje
              <textarea
                className="input"
                rows={5}
                value={form.content}
                onChange={(event) => setForm({ ...form, content: event.target.value })}
                maxLength={2000}
                required
              />
            </label>
            <div className="panel-actions">
              <button type="submit" className="primary" disabled={saving || !form.team_id}>
                {saving ? 'Publicando…' : 'Publicar'}
              </button>
              <button type="button" className="action-button ghost" onClick={() => setOpen(false)}>
                Cancelar
              </button>
            </div>
          </form>
        </FormDialog>
      )}
    </section>
  )
}

export default VolunteerAnnouncements
