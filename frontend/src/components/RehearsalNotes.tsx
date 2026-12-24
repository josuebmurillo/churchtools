// Notas de ensayo de un culto: las ve y las edita todo el equipo. Se guardan solas al dejar de escribir.
import { useCallback, useEffect, useRef, useState } from 'react'
import { authFetch, buildUrl, readableDetail } from '../services/api'

const LOCAL_KEY = 'music_rehearsal_notes_v1'
const SAVE_DELAY_MS = 1200

/** Notas de la versión anterior, que quedaban solo en este navegador. */
const readLocal = (): Record<string, string> => {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '{}') as unknown
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {}
  } catch {
    return {}
  }
}
const forgetLocal = (repertoireId: number) => {
  const rest = readLocal()
  delete rest[String(repertoireId)]
  localStorage.setItem(LOCAL_KEY, JSON.stringify(rest))
}

type RehearsalNotesProps = {
  repertoireId: number
  /** Lo último que se conoce del servidor. */
  notes: string
  onSaved: () => void
}

type Status = 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'conflict'

const STATUS_TEXT: Record<Status, string> = {
  idle: 'Las ve todo el equipo. Se guardan solas.',
  pending: 'Escribiendo…',
  saving: 'Guardando…',
  saved: 'Guardado para todo el equipo.',
  error: '',
  conflict: '',
}

const RehearsalNotes = ({ repertoireId, notes, onSaved }: RehearsalNotesProps) => {
  const [draft, setDraft] = useState(notes)
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState('')
  const [local, setLocal] = useState(() => readLocal()[String(repertoireId)]?.trim() ?? '')
  // Lo guardado y lo escrito, a mano para guardar también al salir de la pantalla.
  const saved = useRef(notes)
  const current = useRef(notes)
  const timer = useRef<number | undefined>(undefined)
  const saving = useRef(false)

  const save = useCallback(
    async (previous = saved.current) => {
      window.clearTimeout(timer.current)
      if (saving.current || current.current.trim() === saved.current.trim()) return
      saving.current = true
      const sent = current.current
      setStatus('saving')
      try {
        const response = await authFetch(buildUrl('music', `/repertoires/${repertoireId}/notes`), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ notes: sent, previous }),
        })
        if (response.status === 409) {
          setStatus('conflict')
          return
        }
        if (!response.ok) throw new Error(readableDetail(await response.text(), response.status))
        saved.current = sent.trim()
        setStatus(current.current === sent ? 'saved' : 'pending')
        if (current.current !== sent) timer.current = window.setTimeout(() => void save(), SAVE_DELAY_MS)
        onSaved()
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudieron guardar las notas.')
        setStatus('error')
      } finally {
        saving.current = false
      }
    },
    [repertoireId, onSaved]
  )

  // Llegaron notas de otra persona: se muestran si aquí no hay nada sin guardar.
  useEffect(() => {
    if (saving.current || current.current.trim() !== saved.current.trim()) return
    saved.current = notes
    current.current = notes
    setDraft(notes)
  }, [notes])

  const saveRef = useRef(save)
  useEffect(() => {
    saveRef.current = save
  }, [save])
  useEffect(() => () => void saveRef.current(), [])

  const change = (value: string) => {
    setDraft(value)
    current.current = value
    if (status === 'conflict') return
    setStatus('pending')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void save(), SAVE_DELAY_MS)
  }

  const latest = async () => {
    const response = await authFetch(buildUrl('music', '/repertoires'))
    if (!response.ok) throw new Error('No se pudieron leer las notas del equipo.')
    const items = (await response.json()) as { id: number; notes?: string | null }[]
    return items.find((item) => item.id === repertoireId)?.notes ?? ''
  }

  /** Dos personas escribieron a la vez: se conservan los dos textos. */
  const keepBoth = async () => {
    try {
      const team = await latest()
      saved.current = team
      const joined = [team, current.current].filter((text) => text.trim()).join('\n\n')
      current.current = joined
      setDraft(joined)
      await save(team)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar las notas.')
      setStatus('error')
    }
  }

  const shareLocal = () => {
    change([current.current, local].filter((text) => text.trim()).join('\n\n'))
    forgetLocal(repertoireId)
    setLocal('')
    void save()
  }

  return (
    <div className="rehearsal-notes">
      <label className="field">
        Notas de ensayo del equipo
        <textarea
          className="input"
          rows={4}
          value={draft}
          onChange={(event) => change(event.target.value)}
          onBlur={() => status === 'pending' && void save()}
          placeholder="Entradas, cortes, dinámicas, cues..."
        />
      </label>
      {status === 'conflict' ? (
        <p className="notice notice--error" role="alert">
          Alguien más cambió estas notas mientras escribías.{' '}
          <button className="action-button" type="button" onClick={() => void keepBoth()}>
            Juntar los dos textos
          </button>
        </p>
      ) : status === 'error' ? (
        <p className="notice notice--error" role="alert">
          {error}{' '}
          <button className="action-button" type="button" onClick={() => void save()}>
            Reintentar
          </button>
        </p>
      ) : (
        <small className="muted" role="status">
          {STATUS_TEXT[status]}
        </small>
      )}
      {local && (
        <p className="notice">
          Tienes notas de este culto guardadas solo en este equipo: «{local.slice(0, 80)}
          {local.length > 80 ? '…' : ''}»{' '}
          <button className="action-button" type="button" onClick={shareLocal}>
            Compartirlas
          </button>{' '}
          <button
            className="action-button ghost"
            type="button"
            onClick={() => {
              forgetLocal(repertoireId)
              setLocal('')
            }}
          >
            Descartarlas
          </button>
        </p>
      )}
    </div>
  )
}

export default RehearsalNotes
