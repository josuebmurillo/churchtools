import { useState, type FormEvent } from 'react'
import { buildUrl, fetchJson } from '../services/api'
import type { Person } from '../types'
import { maritalLabel } from '../utils/people'
import FormDialog from './FormDialog'

type PersonFormProps = {
  /** Sin persona: registra una nueva. */
  person: Person | null
  onSaved: () => void
  onClose: () => void
}

const STATUSES = ['activo', 'inactivo', 'visitante']
const GENDERS = ['femenino', 'masculino']
const MARITAL = ['soltero', 'casado', 'union_libre', 'divorciado', 'separado', 'viudo']
const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)

/** Un valor que ya estaba guardado se ofrece aunque no sea de la lista, para no perderlo al guardar. */
const withCurrent = (options: string[], current: string) =>
  current && !options.includes(current) ? [current, ...options] : options

/** Registrar a una persona o corregir su ficha. */
const PersonForm = ({ person, onSaved, onClose }: PersonFormProps) => {
  const [form, setForm] = useState({
    name: person?.name ?? '',
    email: person?.email ?? '',
    phone: person?.phone ?? '',
    status: person?.status ?? (person ? '' : 'activo'),
    birth_date: person?.birth_date?.slice(0, 10) ?? '',
    gender: person?.gender ?? '',
    marital_status: person?.marital_status ?? '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (field: keyof typeof form) => (event: { target: { value: string } }) =>
    setForm({ ...form, [field]: event.target.value })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const clean = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim() || null]))
      await fetchJson(buildUrl('people', person ? `/people/${person.id}` : '/people'), {
        method: person ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(clean),
      })
      onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la ficha.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <FormDialog title={person ? `Editar a ${person.name}` : 'Nueva persona'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {error && (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        )}
        <label className="field">
          Nombre completo
          <input className="input" value={form.name} onChange={set('name')} required maxLength={200} />
        </label>
        <div className="form-pair">
          <label className="field">
            Teléfono
            <input className="input" type="tel" value={form.phone} onChange={set('phone')} />
          </label>
          <label className="field">
            Correo
            <input className="input" type="email" value={form.email} onChange={set('email')} />
          </label>
          <label className="field">
            Fecha de nacimiento
            <input className="input" type="date" value={form.birth_date} onChange={set('birth_date')} />
          </label>
          <label className="field">
            Sexo
            <select className="input" value={form.gender} onChange={set('gender')}>
              <option value="">Sin dato</option>
              {withCurrent(GENDERS, form.gender).map((value) => (
                <option key={value} value={value}>
                  {capital(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Estado civil
            <select className="input" value={form.marital_status} onChange={set('marital_status')}>
              <option value="">Sin dato</option>
              {withCurrent(MARITAL, form.marital_status).map((value) => (
                <option key={value} value={value}>
                  {maritalLabel(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Estado en la iglesia
            <select className="input" value={form.status} onChange={set('status')}>
              <option value="">Sin dato</option>
              {withCurrent(STATUSES, form.status).map((value) => (
                <option key={value} value={value}>
                  {capital(value)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="row-actions">
          <button className="primary" type="submit" disabled={saving}>
            {saving ? 'Guardando…' : person ? 'Guardar cambios' : 'Registrar persona'}
          </button>
          <button className="action-button ghost" type="button" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
        </div>
      </form>
    </FormDialog>
  )
}

export default PersonForm
