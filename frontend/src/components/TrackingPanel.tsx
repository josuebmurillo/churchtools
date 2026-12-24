import '../utils/registerCharts'
import { Bar, Doughnut } from 'react-chartjs-2'
import type { ChartData } from 'chart.js'
import { useMemo, useState } from 'react'
import GenericTable from './GenericTable'
import Panel from './Panel'
import PersonDetailModal from './PersonDetailModal'
import PersonForm from './PersonForm'
import type { Person } from '../types'

type TrackingRow = {
  id: number
  name: string
  ministry: string
  team: string
  role: string
  courses: string
  status: string
  gender: string
  age: number | string
  marital_status: string
  phone: string
  email: string
  detail_action?: string
}

type TrackingPanelProps = {
  demographicTotal: number
  serversCount: number
  genderDoughnut: ChartData<'doughnut', number[], unknown>
  agePyramid: ChartData<'bar', number[], unknown>
  maritalDoughnut: ChartData<'doughnut', number[], unknown>
  maritalHasData: boolean
  trackingSearch: string
  setTrackingSearch: (value: string) => void
  filteredTrackingRows: Record<string, unknown>[]
  peopleLoading: boolean
  teamMembersLoading: boolean
  peopleError?: string | null
  peopleById: Map<number, Person>
  canEditPeople: boolean
  onPeopleChanged: () => void
}

const TrackingPanel = ({
  demographicTotal,
  serversCount,
  genderDoughnut,
  agePyramid,
  maritalDoughnut,
  maritalHasData,
  trackingSearch,
  setTrackingSearch,
  filteredTrackingRows,
  peopleLoading,
  teamMembersLoading,
  peopleError,
  peopleById,
  canEditPeople,
  onPeopleChanged,
}: TrackingPanelProps) => {
  const [selectedRow, setSelectedRow] = useState<TrackingRow | null>(null)
  // Persona que se edita, 'new' para registrar una, o null si el formulario está cerrado.
  const [editing, setEditing] = useState<Person | 'new' | null>(null)
  // Abajo siempre: las tarjetas son angostas y a la derecha la leyenda se cortaba.
  const doughnutLegendPosition = 'bottom' as const

  const rows = useMemo(() => filteredTrackingRows as TrackingRow[], [filteredTrackingRows])

  return (
    <section className="section-grid">
      <Panel
        title="Seguimiento de Miembros"
        subtitle="Consulta estado, perfil y participación de cada persona."
        className="module-panel--full"
        actions={
          canEditPeople ? (
            <button className="primary" type="button" onClick={() => setEditing('new')}>
              + Nueva persona
            </button>
          ) : undefined
        }
      >
        <div className="demo-dashboard">
          <div className="demo-card">
            <span className="demo-label">Total miembros</span>
            <strong className="demo-value">{demographicTotal}</strong>
            <span className="demo-meta">Servidores activos: {serversCount}</span>
          </div>
          <div className="demo-card demo-card--donut">
            <span className="demo-label">Sexo</span>
            <div className="demo-chart">
              <Doughnut
                data={genderDoughnut}
                options={{
                  plugins: { legend: { position: doughnutLegendPosition, labels: { color: '#64748b', boxWidth: 10, boxHeight: 10, padding: 8, font: { size: 11 } } } },
                  cutout: '65%',
                }}
              />
            </div>
          </div>
          <div className="demo-card">
            <span className="demo-label">Rangos de edad</span>
            <div className="demo-chart demo-chart--tall">
              <Bar
                data={agePyramid}
                options={{
                  indexAxis: 'y',
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: {
                    legend: {
                      position: 'bottom',
                      labels: {
                        color: '#64748b',
                        boxWidth: 10,
                        boxHeight: 10,
                        padding: 10,
                        font: { size: 11 },
                      },
                    },
                  },
                  scales: {
                    x: {
                      ticks: {
                        color: '#64748b',
                        maxTicksLimit: 5,
                        callback: (value) => Math.abs(Number(value)).toString(),
                      },
                      grid: { color: 'rgba(148, 163, 184, 0.25)' },
                    },
                    y: {
                      ticks: {
                        color: '#64748b',
                        font: { size: 11 },
                      },
                      grid: { display: false },
                    },
                  },
                }}
              />
            </div>
          </div>
          <div className="demo-card demo-card--donut">
            <span className="demo-label">Estado civil</span>
            {maritalHasData ? (
              <div className="demo-chart">
                <Doughnut
                  data={maritalDoughnut}
                  options={{
                    plugins: { legend: { position: doughnutLegendPosition, labels: { color: '#64748b', boxWidth: 10, boxHeight: 10, padding: 8, font: { size: 11 } } } },
                    cutout: '65%',
                  }}
                />
              </div>
            ) : (
              <span className="demo-meta">Sin datos disponibles</span>
            )}
          </div>
        </div>

        <label className="field">
          Buscar persona
          <input
            className="input"
            value={trackingSearch}
            onChange={(event) => setTrackingSearch(event.target.value)}
            placeholder="Nombre, correo, teléfono, ministerio, equipo o rol"
          />
        </label>

        <GenericTable
          className="tracking-members-table"
          columns={[
            { key: 'name', label: 'Nombre' },
            { key: 'ministry', label: 'Ministerio' },
            { key: 'team', label: 'Equipo' },
            { key: 'role', label: 'Rol' },
            {
              key: 'detail_action',
              label: 'Detalle',
              render: (_, row) => (
                <button
                  className="action-button ghost"
                  type="button"
                  onClick={() => setSelectedRow(row as TrackingRow)}
                >
                  Ver ficha
                </button>
              ),
            },
          ]}
          rows={rows}
          loading={peopleLoading || teamMembersLoading}
          emptyMessage={peopleError ?? 'No se encontraron coincidencias.'}
        />
      </Panel>

      {/* Modal para detalles de persona */}
      <PersonDetailModal
        isOpen={selectedRow !== null}
        person={selectedRow}
        onClose={() => setSelectedRow(null)}
        onEdit={
          canEditPeople && selectedRow
            ? () => {
                setEditing(peopleById.get(selectedRow.id) ?? null)
                setSelectedRow(null)
              }
            : undefined
        }
      />
      {editing && (
        <PersonForm
          person={editing === 'new' ? null : editing}
          onSaved={onPeopleChanged}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  )
}

export default TrackingPanel

