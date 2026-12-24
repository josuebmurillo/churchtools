import { useMemo, useState } from 'react'
import FormDialog from './FormDialog'
import type { FormEvent } from 'react'
import type { Consejeria, Person } from '../types'
import GenericTable from './GenericTable'
import Panel from './Panel'
import ConsejeriaDetailModal from './ConsejeriaDetailModal'
import { estadoLabel, formatConsejeriaDate } from '../utils/consejeria'

type ConsejeriaForm = {
  id: string
  solicitante_person_id: string
  consejero_person_id: string
  fecha: string
  motivo: string
  observaciones: string
  estado: string
}

type ConsejeriaPanelProps = {
  consejerias: Consejeria[]
  consejeriasLoading: boolean
  consejeriasError?: string | null
  people: Person[]
  serverPeople: Person[]
  peopleById: Map<number, Person>
  consejeriaForm: ConsejeriaForm
  setConsejeriaForm: (value: ConsejeriaForm) => void
  consejeriaSearch: string
  setConsejeriaSearch: (value: string) => void
  /** Devuelve true si se guardó: entonces se cierra la ventana. */
  handleCreateConsejeria: (event: FormEvent<HTMLFormElement>) => Promise<boolean>
  handleStartEditConsejeria: (id: number) => void
  handleCloseConsejeria: (id: number) => void
  handleCancelConsejeriaEdit: () => void
}

const ConsejeriaPanel = ({
  consejerias,
  consejeriasLoading,
  consejeriasError,
  people,
  serverPeople,
  peopleById,
  consejeriaForm,
  setConsejeriaForm,
  consejeriaSearch,
  setConsejeriaSearch,
  handleCreateConsejeria,
  handleStartEditConsejeria,
  handleCloseConsejeria,
  handleCancelConsejeriaEdit,
}: ConsejeriaPanelProps) => {
  const [selectedConsejeria, setSelectedConsejeria] = useState<Consejeria | null>(null)
  // El formulario se abre en una ventana: al registrar una nueva o al editar una.
  const [formOpen, setFormOpen] = useState(false)
  const closeForm = () => {
    setFormOpen(false)
    handleCancelConsejeriaEdit()
  }
  const openNew = () => {
    handleCancelConsejeriaEdit()
    setFormOpen(true)
  }
  const submitForm = async (event: FormEvent<HTMLFormElement>) => {
    if (await handleCreateConsejeria(event)) setFormOpen(false)
  }

  const filteredRows = useMemo(() => {
    const rows = consejerias.map((item) => ({
      id: item.id,
      fecha: formatConsejeriaDate(item.fecha),
      solicitante:
        peopleById.get(item.solicitante_person_id)?.name ?? `#${item.solicitante_person_id}`,
      consejero: item.consejero_person_id
        ? peopleById.get(item.consejero_person_id)?.name ?? `#${item.consejero_person_id}`
        : 'Sin asignar',
      motivo: item.motivo,
      estado: estadoLabel(item.estado),
      observaciones: item.observaciones ?? '—',
      actions: '',
      _original: item,
    }))
    const query = consejeriaSearch.trim().toLowerCase()
    if (!query) return rows
    return rows.filter((row) =>
      Object.values(row).some((value) => {
        if (typeof value === 'object') return false
        return String(value).toLowerCase().includes(query)
      })
    )
  }, [consejerias, peopleById, consejeriaSearch])

  return (
    <section className="section-grid">

      <Panel
        title="Consejerías"
        subtitle="Busca por persona, motivo o estado. Toca «Ver detalle» para editar o cerrar una."
        actions={
          <button className="primary" type="button" onClick={openNew}>
            + Nueva consejería
          </button>
        }
      >
        <label className="field">
          Buscar consejería
          <input
            className="input"
            value={consejeriaSearch}
            onChange={(event) => setConsejeriaSearch(event.target.value)}
            placeholder="Solicitante, consejero, motivo o estado"
          />
        </label>

        <GenericTable
          columns={[
            { key: 'fecha', label: 'Fecha' },
            { key: 'solicitante', label: 'Solicitante' },
            { key: 'consejero', label: 'Consejero' },
            { key: 'motivo', label: 'Motivo' },
            { key: 'estado', label: 'Estado' },
            {
              key: 'actions',
              label: 'Acciones',
              render: (_, row) => (
                <button
                  className="action-button ghost"
                  type="button"
                  onClick={() => setSelectedConsejeria((row as { _original: Consejeria })._original)}
                >
                  Ver detalle
                </button>
              ),
            },
          ]}
          rows={filteredRows}
          loading={consejeriasLoading}
          emptyMessage={consejeriasError ?? 'No hay consejerías registradas.'}
        />
      </Panel>

      {formOpen && (
        <FormDialog
          title={consejeriaForm.id ? 'Editar consejería' : 'Nueva consejería'}
          hint="La información de una consejería es confidencial."
          onClose={closeForm}
        >
            <form className="form" onSubmit={submitForm}>
              <label className="field">
                Persona solicitante
                <select
                  className="input"
                  value={consejeriaForm.solicitante_person_id}
                  onChange={(event) =>
                    setConsejeriaForm({ ...consejeriaForm, solicitante_person_id: event.target.value })
                  }
                  required
                >
                  <option value="">Selecciona una persona</option>
                  {people.map((person) => (
                    <option key={`consejeria-solicitante-${person.id}`} value={person.id}>
                      {person.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                Consejero
                <select
                  className="input"
                  value={consejeriaForm.consejero_person_id}
                  onChange={(event) =>
                    setConsejeriaForm({
                      ...consejeriaForm,
                      consejero_person_id: event.target.value,
                      // Al asignar consejero a una solicitud, pasa a abierta.
                      estado:
                        consejeriaForm.estado === 'solicitada' && event.target.value ? 'abierta' : consejeriaForm.estado,
                    })
                  }
                  required={!['solicitada', 'cerrada'].includes(consejeriaForm.estado)}
                >
                  <option value="">Selecciona un consejero</option>
                  {serverPeople.map((person) => (
                    <option key={`consejeria-consejero-${person.id}`} value={person.id}>
                      {person.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                Fecha
                <input
                  className="input"
                  type="date"
                  value={consejeriaForm.fecha}
                  onChange={(event) => setConsejeriaForm({ ...consejeriaForm, fecha: event.target.value })}
                  required
                />
              </label>

              <label className="field">
                Motivo
                <input
                  className="input"
                  value={consejeriaForm.motivo}
                  onChange={(event) => setConsejeriaForm({ ...consejeriaForm, motivo: event.target.value })}
                  required
                />
              </label>

              <label className="field">
                Observaciones
                <input
                  className="input"
                  value={consejeriaForm.observaciones}
                  onChange={(event) =>
                    setConsejeriaForm({ ...consejeriaForm, observaciones: event.target.value })
                  }
                />
              </label>

              <label className="field">
                Estado
                <select
                  className="input"
                  value={consejeriaForm.estado}
                  onChange={(event) => setConsejeriaForm({ ...consejeriaForm, estado: event.target.value })}
                >
                  <option value="solicitada">Solicitada (sin consejero)</option>
                  <option value="abierta">Abierta</option>
                  <option value="en_proceso">En proceso</option>
                  <option value="cerrada">Cerrada</option>
                </select>
              </label>

              <div className="row-actions">
                <button className="primary" type="submit">
                  {consejeriaForm.id ? 'Actualizar consejería' : 'Guardar consejería'}
                </button>
                <button className="action-button ghost" type="button" onClick={closeForm}>
                  Cancelar
                </button>
              </div>
            </form>
        </FormDialog>
      )}

      {/* Modal para detalles de consejería */}
      <ConsejeriaDetailModal
        isOpen={selectedConsejeria !== null}
        consejeria={selectedConsejeria}
        solicitanteName={
          selectedConsejeria
            ? peopleById.get(selectedConsejeria.solicitante_person_id)?.name ?? 'Desconocido'
            : ''
        }
        consejeroName={
          selectedConsejeria
            ? selectedConsejeria.consejero_person_id
              ? peopleById.get(selectedConsejeria.consejero_person_id)?.name ?? 'Desconocido'
              : 'Sin asignar'
            : ''
        }
        onClose={() => setSelectedConsejeria(null)}
        onEdit={(id) => {
          handleStartEditConsejeria(id)
          setSelectedConsejeria(null)
          setFormOpen(true)
        }}
        onClose_Action={(id) => {
          handleCloseConsejeria(id)
          setSelectedConsejeria(null)
        }}
      />
    </section>
  )
}

export default ConsejeriaPanel
