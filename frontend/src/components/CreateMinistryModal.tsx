import type { Ministry } from '../types'
import FloatingPanel from './FloatingPanel'

type CreateMinistryModalProps = {
  isOpen: boolean
  onClose: () => void
  ministryForm: { name: string; description: string; parent_id: string }
  setMinistryForm: (value: { name: string; description: string; parent_id: string }) => void
  ministries: Ministry[]
  handleCreateMinistry: (event: React.FormEvent<HTMLFormElement>) => void
}

const CreateMinistryModal = ({
  isOpen,
  onClose,
  ministryForm,
  setMinistryForm,
  ministries,
  handleCreateMinistry,
}: CreateMinistryModalProps) => {
  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    handleCreateMinistry(e)
    // Limpiar el formulario después de enviar
    setMinistryForm({ name: '', description: '', parent_id: '' })
  }

  return (
    <FloatingPanel
      isOpen={isOpen}
      title="Crear Ministerio"
      onClose={onClose}
      size="medium"
    >
      <div style={{ padding: '0 20px' }}>
        <form className="form" onSubmit={handleSubmit}>
          <label className="field">
            Nombre
            <input
              className="input"
              value={ministryForm.name}
              onChange={(event) => setMinistryForm({ ...ministryForm, name: event.target.value })}
              placeholder="Nombre del ministerio"
              required
            />
          </label>
          <label className="field">
            Descripción
            <input
              className="input"
              value={ministryForm.description}
              onChange={(event) =>
                setMinistryForm({ ...ministryForm, description: event.target.value })
              }
              placeholder="Descripción (opcional)"
            />
          </label>
          <label className="field">
            Ministerio padre (opcional)
            <select
              className="input"
              value={ministryForm.parent_id}
              onChange={(event) =>
                setMinistryForm({ ...ministryForm, parent_id: event.target.value })
              }
            >
              <option value="">Sin ministerio padre</option>
              {ministries.map((ministry) => (
                <option key={`parent-${ministry.id}`} value={ministry.id}>
                  {ministry.name}
                </option>
              ))}
            </select>
          </label>
          <div style={{ display: 'flex', gap: '10px', marginTop: '20px' }}>
            <button className="primary" type="submit">
              Crear ministerio
            </button>
            <button
              className="action-button"
              type="button"
              onClick={onClose}
            >
              Cancelar
            </button>
          </div>
        </form>
      </div>
    </FloatingPanel>
  )
}

export default CreateMinistryModal
