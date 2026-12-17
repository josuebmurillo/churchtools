import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Bar, Doughnut, Line } from 'react-chartjs-2'
import GenericTable from './GenericTable'
import Panel from './Panel'
import type { AttendanceSnapshot, Event } from '../types'
import { toLocalDateKey } from '../utils/calendar'
import type { ChartData, ChartOptions } from 'chart.js'

type MetricsPanelProps = {
  teamMembersCount: number
  volunteersByMinistrySize: number
  rolesAverage: number
  volunteersByMinistryChart: ChartData<'bar', number[], unknown>
  demographicTotal: number
  serversCount: number
  genderDoughnut: ChartData<'doughnut', number[], unknown>
  agePyramid: ChartData<'bar', number[], unknown>
  maritalDoughnut: ChartData<'doughnut', number[], unknown>
  maritalHasData: boolean
  attendanceHistory: {
    data: AttendanceSnapshot[]
    loading: boolean
    error?: string | null
  }
  participationChart: ChartData<'line', number[], unknown>
  chartOptions: ChartOptions<'line'>
  events: Event[]
  attendanceTotals: {
    total_asistencia: number
    total_visitantes: number
    total_servidores: number
  }
  onCreateAttendanceReport: (payload: { fecha: string; event_id: number | null; total_visitantes: number; total_servidores: number }) => Promise<void>
  onUpdateAttendanceReport: (id: number, payload: { fecha: string; event_id: number | null; total_visitantes: number; total_servidores: number }) => Promise<void>
  onDeleteAttendanceReport: (id: number) => Promise<void>
}

const MetricsPanel = ({
  teamMembersCount,
  volunteersByMinistrySize,
  rolesAverage,
  volunteersByMinistryChart,
  demographicTotal,
  serversCount,
  genderDoughnut,
  agePyramid,
  maritalDoughnut,
  maritalHasData,
  attendanceHistory,
  participationChart,
  chartOptions,
  events,
  attendanceTotals,
  onCreateAttendanceReport,
  onUpdateAttendanceReport,
  onDeleteAttendanceReport,
}: MetricsPanelProps) => {
  const [isLargeScreen, setIsLargeScreen] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : false
  )
  const [attendanceForm, setAttendanceForm] = useState({
    fecha: toLocalDateKey(new Date()),
    event_id: '',
    total_visitantes: '',
    total_servidores: '',
  })
  const [attendanceSubmitting, setAttendanceSubmitting] = useState(false)
  const [editingAttendanceId, setEditingAttendanceId] = useState<number | null>(null)

  const worshipEvents = useMemo(
    () => events.filter((item) => item.is_worship),
    [events]
  )

  const formatEventLabel = (item: Event) => {
    const dateLabel = item.date ? item.date.split('T')[0] : 'sin fecha'
    return `${item.name} (${dateLabel})`
  }

  useEffect(() => {
    if (typeof window === 'undefined') return

    const mediaQuery = window.matchMedia('(min-width: 1024px)')
    const updateSize = () => setIsLargeScreen(mediaQuery.matches)
    updateSize()

    mediaQuery.addEventListener('change', updateSize)
    return () => mediaQuery.removeEventListener('change', updateSize)
  }, [])

  const doughnutLegendPosition = isLargeScreen ? 'right' : 'bottom'

  const handleAttendanceSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAttendanceSubmitting(true)
    try {
      const payload = {
        fecha: attendanceForm.fecha,
        event_id: attendanceForm.event_id ? Number(attendanceForm.event_id) : null,
        total_visitantes: Number(attendanceForm.total_visitantes || 0),
        total_servidores: Number(attendanceForm.total_servidores || 0),
      }
      if (editingAttendanceId) {
        await onUpdateAttendanceReport(editingAttendanceId, payload)
      } else {
        await onCreateAttendanceReport(payload)
      }
      setEditingAttendanceId(null)
      setAttendanceForm({
        fecha: toLocalDateKey(new Date()),
        event_id: '',
        total_visitantes: '',
        total_servidores: '',
      })
    } finally {
      setAttendanceSubmitting(false)
    }
  }

  return (
    <section className="section-grid">
    <Panel title="Registrar reportes" subtitle="Ingresa reportes manuales y asócialos a un evento cuando aplique." className="module-panel--full">
      <div className="section-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
        <form className="form" onSubmit={handleAttendanceSubmit}>
          <label className="field">
            Fecha
            <input
              className="input"
              type="date"
              value={attendanceForm.fecha}
              onChange={(event) => setAttendanceForm({ ...attendanceForm, fecha: event.target.value })}
              required
              disabled={Boolean(attendanceForm.event_id)}
            />
          </label>
          <label className="field">
            Evento culto asociado
            <select
              className="input"
              value={attendanceForm.event_id}
              onChange={(event) => {
                const selectedEventId = event.target.value
                if (!selectedEventId) {
                  setAttendanceForm({
                    ...attendanceForm,
                    event_id: '',
                  })
                  return
                }
                const selectedEvent = worshipEvents.find((item) => item.id === Number(selectedEventId))
                setAttendanceForm({
                  ...attendanceForm,
                  event_id: selectedEventId,
                  fecha: selectedEvent?.date ? selectedEvent.date.split('T')[0] : attendanceForm.fecha,
                })
              }}
            >
              <option value="">Sin evento asociado</option>
              {worshipEvents.map((item) => (
                <option key={`attendance-event-${item.id}`} value={item.id}>{formatEventLabel(item)}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Visitantes
            <input className="input" type="number" min="0" value={attendanceForm.total_visitantes} onChange={(event) => setAttendanceForm({ ...attendanceForm, total_visitantes: event.target.value })} required />
          </label>
          <label className="field">
            Servidores
            <input className="input" type="number" min="0" value={attendanceForm.total_servidores} onChange={(event) => setAttendanceForm({ ...attendanceForm, total_servidores: event.target.value })} required />
          </label>
          <label className="field">
            Asistencia total (automática)
            <input
              className="input"
              type="number"
              value={Number(attendanceForm.total_visitantes || 0) + Number(attendanceForm.total_servidores || 0)}
              readOnly
            />
          </label>
          <div className="row-actions">
            <button className="primary" type="submit" disabled={attendanceSubmitting}>{attendanceSubmitting ? 'Guardando…' : editingAttendanceId ? 'Actualizar asistencia' : 'Guardar asistencia'}</button>
            {editingAttendanceId && (
              <button className="action-button ghost" type="button" onClick={() => {
                setEditingAttendanceId(null)
                setAttendanceForm({ fecha: toLocalDateKey(new Date()), event_id: '', total_visitantes: '', total_servidores: '' })
              }}>
                Cancelar edición
              </button>
            )}
          </div>
        </form>
      </div>
    </Panel>

    <Panel title="Métricas de ministerios" subtitle="Resumen operativo de equipos, ministerios y roles." className="module-panel--full">
      <div className="mini-dashboard">
        <div className="mini-card">
          <span className="mini-label">Miembros activos</span>
          <strong className="mini-value">{teamMembersCount}</strong>
          <span className="mini-meta">Miembros asignados a equipos</span>
        </div>
        <div className="mini-card">
          <span className="mini-label">Ministerios con equipos</span>
          <strong className="mini-value">{volunteersByMinistrySize}</strong>
          <span className="mini-meta">Ministerios con equipos activos</span>
        </div>
        <div className="mini-card">
          <span className="mini-label">Roles por ministerio</span>
          <strong className="mini-value">{rolesAverage}</strong>
          <span className="mini-meta">Promedio de roles registrados</span>
        </div>
        <div className="mini-card mini-card--wide">
          <span className="mini-label">Miembros por ministerio</span>
          <div className="mini-chart">
            <Bar
              data={volunteersByMinistryChart}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { display: false },
                },
                scales: {
                  x: {
                    ticks: { color: '#6b7280', maxRotation: 0, autoSkip: true },
                    grid: { display: false },
                  },
                  y: {
                    ticks: { color: '#6b7280' },
                    grid: { color: 'rgba(148, 163, 184, 0.3)' },
                  },
                },
              }}
            />
          </div>
        </div>
      </div>
    </Panel>

    <Panel title="Métricas demográficas" subtitle="Composición de miembros por sexo, edad y estado civil." className="module-panel--full">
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
                plugins: { legend: { position: doughnutLegendPosition, labels: { color: '#64748b' } } },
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
                  plugins: {
                    legend: { position: doughnutLegendPosition, labels: { color: '#64748b' } },
                  },
                  cutout: '65%',
                }}
              />
            </div>
          ) : (
            <span className="demo-meta">Sin datos disponibles</span>
          )}
        </div>
      </div>
    </Panel>

    <Panel title="Asistencia registrada" subtitle="Visitantes, servidores y total por fecha y evento.">
      <div className="chart-card">
        {attendanceHistory.loading ? (
          <div className="table-row loading">Cargando métricas...</div>
        ) : attendanceHistory.data.length === 0 ? (
          <div className="table-row loading">
            {attendanceHistory.error ?? 'No hay datos históricos disponibles.'}
          </div>
        ) : (
          <Line data={participationChart} options={chartOptions} />
        )}
      </div>
      <GenericTable
        className="metrics-attendance-table"
        columns={[
          { key: 'fecha', label: 'Fecha' },
          { key: 'event_name', label: 'Evento', render: (value) => value || 'Sin evento' },
          { key: 'total_visitantes', label: 'Visitantes' },
          { key: 'total_servidores', label: 'Servidores' },
          { key: 'total_asistencia', label: 'Asistencia' },
          {
            key: 'id',
            label: 'Acciones',
            render: (_, row) => (
              <div className="row-actions">
                <button
                  className="action-button ghost"
                  type="button"
                  onClick={() => {
                    setEditingAttendanceId(row.id)
                    setAttendanceForm({
                      fecha: row.fecha,
                      event_id: row.event_id ? String(row.event_id) : '',
                      total_visitantes: String(row.total_visitantes),
                      total_servidores: String(row.total_servidores),
                    })
                  }}
                >
                  Editar
                </button>
                <button
                  className="action-button danger"
                  type="button"
                  onClick={async () => {
                    if (!window.confirm('¿Eliminar este reporte de asistencia?')) return
                    await onDeleteAttendanceReport(row.id)
                    if (editingAttendanceId === row.id) {
                      setEditingAttendanceId(null)
                    }
                  }}
                >
                  Eliminar
                </button>
              </div>
            ),
          },
        ]}
        rows={attendanceHistory.data}
        loading={attendanceHistory.loading}
        emptyMessage={attendanceHistory.error ?? 'No hay asistencia registrada.'}
      />
    </Panel>

    <div className="card">
      <div className="card-header">
        <h3>Último corte de asistencia</h3>
      </div>
      <div className="detail">Asistencia</div>
      <strong>{attendanceTotals.total_asistencia}</strong>
      <div className="detail">Visitantes</div>
      <strong>{attendanceTotals.total_visitantes}</strong>
      <div className="detail">Servidores</div>
      <strong>{attendanceTotals.total_servidores}</strong>
    </div>
  </section>
  )
}

export default MetricsPanel
