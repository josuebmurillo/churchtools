// "Consejería" en la app de Voluntarios: la persona pide una consejería y ve en qué va. Lo que se
// habla y las notas del consejero no se muestran aquí; la asignación la hace Administración.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import FormDialog from './FormDialog'
import { formatShortDate } from '../utils/calendar'
import { fetchMyCounseling, requestCounseling, type CounselingRequest } from '../services/volunteer'

const STATE_LABELS: Record<string, string> = {
  solicitada: 'Solicitada: pronto te contactan',
  abierta: 'Asignada',
  en_proceso: 'En proceso',
  cerrada: 'Cerrada',
}

const CounselingRequests = () => {
  const [items, setItems] = useState<CounselingRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ motivo: '', preferencia: '' })
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [flash, setFlash] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setItems(await fetchMyCounseling())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar tus solicitudes.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const pending = items.some((item) => item.estado === 'solicitada')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setFormError('')
    try {
      const created = await requestCounseling({ motivo: form.motivo, preferencia: form.preferencia || undefined })
      setItems((current) => [created, ...current])
      setOpen(false)
      setFlash('Recibimos tu solicitud. Alguien del equipo de consejería te va a contactar.')
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="module-panel agenda">
      <header className="agenda-header volunteer-header">
        <div>
          <span className="kicker">Voluntarios</span>
          <h2>Consejería</h2>
          <p>Si necesitas hablar con alguien, pide una consejería. Es confidencial.</p>
        </div>
        <button
          type="button"
          className="primary"
          disabled={pending}
          aria-describedby={pending ? 'consejeria-en-espera' : undefined}
          onClick={() => {
            setForm({ motivo: '', preferencia: '' })
            setFormError('')
            setOpen(true)
          }}
        >
          + Pedir consejería
        </button>
      </header>

      {pending && !flash && (
        <p className="notice" id="consejeria-en-espera">
          Ya tienes una solicitud en espera. Cuando te asignen a alguien podrás pedir otra.
        </p>
      )}
      {flash && (
        <p className="notice notice--success" role="status">
          {flash}
        </p>
      )}
      {error && (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <div className="loading">Cargando…</div>
      ) : items.length === 0 ? (
        <div className="summary-empty">No has pedido ninguna consejería.</div>
      ) : (
        <ul className="volunteer-list">
          {items.map((item) => (
            <li key={item.id} className="volunteer-card">
              <div className="volunteer-card__head">
                <strong>{formatShortDate(item.fecha)}</strong>
                <span className={`volunteer-tag ${item.estado === 'solicitada' ? 'is-pending' : ''}`}>
                  {STATE_LABELS[item.estado] ?? item.estado}
                </span>
              </div>
              <p className="volunteer-card__body">{item.motivo}</p>
              {item.consejero && <small>Te acompaña: {item.consejero}</small>}
            </li>
          ))}
        </ul>
      )}

      {open && (
        <FormDialog title="Pedir consejería" hint="Solo lo ve el equipo de consejería." onClose={() => setOpen(false)}>
          <form className="form" onSubmit={submit}>
            {formError && (
              <p className="notice notice--error" role="alert">
                {formError}
              </p>
            )}
            <label className="field">
              ¿Sobre qué te gustaría hablar?
              <textarea
                className="input"
                rows={4}
                value={form.motivo}
                onChange={(event) => setForm({ ...form, motivo: event.target.value })}
                placeholder="Puedes ser breve; lo conversan en persona."
                minLength={3}
                maxLength={500}
                required
              />
            </label>
            <label className="field">
              ¿Cuándo te queda bien? (opcional)
              <input
                className="input"
                value={form.preferencia}
                onChange={(event) => setForm({ ...form, preferencia: event.target.value })}
                placeholder="Ej: martes en la tarde o después del culto"
                maxLength={200}
              />
            </label>
            <div className="panel-actions">
              <button type="submit" className="primary" disabled={saving}>
                {saving ? 'Enviando…' : 'Enviar solicitud'}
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

export default CounselingRequests
