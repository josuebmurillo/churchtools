// Comunicados desde Administración: para toda la iglesia, un grupo, un ministerio o un equipo.
// La gente los lee en la app de Voluntarios.
import { useMemo, useState, type FormEvent } from 'react'
import { useApiData } from '../hooks/useApiData'
import { buildUrl, fetchJson } from '../services/api'
import type { Ministry, Team } from '../types'
import { dateKeyOf, formatShortDate, toLocalDateKey } from '../utils/calendar'
import { confirmAction } from '../utils/confirm'
import { matchesWords } from '../utils/text'
import FormDialog from './FormDialog'
import Panel from './Panel'

type Announcement = {
  id: number
  title: string
  content: string
  audience: string
  ministry_id?: number | null
  team_id?: number | null
  published_at?: string | null
}

const AUDIENCES: Record<string, string> = {
  all: 'Toda la iglesia',
  members: 'Miembros',
  volunteers: 'Voluntarios (quien sirve en un equipo)',
  leaders: 'Líderes de equipo',
  ministry: 'Un ministerio',
  team: 'Un equipo',
}
const EMPTY = { id: 0, title: '', content: '', audience: 'all', ministry_id: '', team_id: '', published_at: '' }
const PAGE = 20

type AnnouncementsPanelProps = { ministries: Ministry[]; teams: Team[] }

const AnnouncementsPanel = ({ ministries, teams }: AnnouncementsPanelProps) => {
  const announcements = useApiData<Announcement[]>(buildUrl('comms', '/announcements'), [])
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [form, setForm] = useState<typeof EMPTY | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const audienceName = (item: Announcement) => {
    if (item.audience === 'ministry') return ministries.find((row) => row.id === item.ministry_id)?.name ?? 'Ministerio'
    if (item.audience === 'team') return teams.find((row) => row.id === item.team_id)?.name ?? 'Equipo'
    return AUDIENCES[item.audience]?.replace(/ \(.*/, '') ?? item.audience
  }

  const found = useMemo(
    () =>
      announcements.data
        .filter((item) => matchesWords(`${item.title} ${item.content}`, search))
        .sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? '') || b.id - a.id),
    [announcements.data, search]
  )

  const open = (item?: Announcement) => {
    setError('')
    setForm(
      item
        ? {
            id: item.id,
            title: item.title,
            content: item.content,
            audience: item.audience,
            ministry_id: item.ministry_id ? String(item.ministry_id) : '',
            team_id: item.team_id ? String(item.team_id) : '',
            published_at: item.published_at ?? '',
          }
        : EMPTY
    )
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!form) return
    setSaving(true)
    setError('')
    try {
      await fetchJson(buildUrl('comms', form.id ? `/announcements/${form.id}` : '/announcements'), {
        method: form.id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: form.title.trim(),
          content: form.content.trim(),
          audience: form.audience,
          ministry_id: form.audience === 'ministry' ? Number(form.ministry_id) : null,
          team_id: form.audience === 'team' ? Number(form.team_id) : null,
          published_at: form.published_at || toLocalDateKey(new Date()),
        }),
      })
      setForm(null)
      announcements.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el comunicado.')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (item: Announcement) => {
    if (!(await confirmAction(`¿Borrar el comunicado «${item.title}»? Deja de verse en Voluntarios.`, 'Borrar'))) return
    try {
      await fetchJson(buildUrl('comms', `/announcements/${item.id}`), { method: 'DELETE' })
      setError('')
      announcements.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo borrar el comunicado.')
    }
  }

  return (
    <Panel
      title="Comunicados"
      subtitle="Avisos que cada persona lee en la app de Voluntarios, según a quién van dirigidos."
      className="module-panel--full"
      actions={
        <button className="primary" type="button" onClick={() => open()}>
          + Nuevo comunicado
        </button>
      }
    >
      {announcements.data.length > 5 && (
        <label className="field">
          Buscar comunicado
          <input
            className="input"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Título o texto"
          />
        </label>
      )}
      {(announcements.error || (error && !form)) && (
        <p className="notice notice--error" role="alert">
          {announcements.error || error}
        </p>
      )}
      {announcements.loading && announcements.data.length === 0 ? (
        <div className="loading">Cargando comunicados…</div>
      ) : found.length === 0 ? (
        <div className="summary-empty">
          {search ? 'Ningún comunicado coincide.' : 'Todavía no hay comunicados.'}
        </div>
      ) : (
        <ul className="volunteer-list">
          {found.slice(0, limit).map((item) => (
            <li key={item.id} className="volunteer-card">
              <div className="volunteer-card__head">
                <strong>{item.title}</strong>
                <span className="volunteer-tag">{audienceName(item)}</span>
              </div>
              <p className="volunteer-card__body">{item.content}</p>
              <div className="volunteer-card__foot">
                <small>{item.published_at ? formatShortDate(dateKeyOf(item.published_at)) : ''}</small>
                <div className="row-actions row-actions--inline">
                  <button type="button" className="action-button ghost" onClick={() => open(item)}>
                    Editar
                  </button>
                  <button type="button" className="action-button danger" onClick={() => void remove(item)}>
                    Borrar
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {found.length > limit && (
        <button className="action-button ghost table-more" type="button" onClick={() => setLimit(limit + PAGE)}>
          Mostrar más (quedan {found.length - limit})
        </button>
      )}

      {form && (
        <FormDialog title={form.id ? 'Editar comunicado' : 'Nuevo comunicado'} onClose={() => setForm(null)}>
          <form className="form" onSubmit={submit}>
            {error && (
              <p className="notice notice--error" role="alert">
                {error}
              </p>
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
            <label className="field">
              Para
              <select
                className="input"
                value={form.audience}
                onChange={(event) => setForm({ ...form, audience: event.target.value })}
              >
                {Object.entries(AUDIENCES).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {form.audience === 'ministry' && (
              <label className="field">
                Ministerio
                <select
                  className="input"
                  value={form.ministry_id}
                  onChange={(event) => setForm({ ...form, ministry_id: event.target.value })}
                  required
                >
                  <option value="">Elige el ministerio</option>
                  {ministries.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {form.audience === 'team' && (
              <label className="field">
                Equipo
                <select
                  className="input"
                  value={form.team_id}
                  onChange={(event) => setForm({ ...form, team_id: event.target.value })}
                  required
                >
                  <option value="">Elige el equipo</option>
                  {teams.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="row-actions">
              <button className="primary" type="submit" disabled={saving}>
                {saving ? 'Guardando…' : form.id ? 'Guardar cambios' : 'Publicar'}
              </button>
              <button className="action-button ghost" type="button" onClick={() => setForm(null)} disabled={saving}>
                Cancelar
              </button>
            </div>
          </form>
        </FormDialog>
      )}
    </Panel>
  )
}

export default AnnouncementsPanel
