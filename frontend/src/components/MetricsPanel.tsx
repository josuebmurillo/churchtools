import '../utils/registerCharts'
import { confirmAction } from '../utils/confirm'
import { useMemo, useState, type FormEvent } from 'react'
import FormDialog from './FormDialog'
import { Bar, Doughnut, Line } from 'react-chartjs-2'
import GenericTable from './GenericTable'
import Panel from './Panel'
import type { AttendanceSnapshot, Event } from '../types'
import { dateKeyOf, formatShortDate, toLocalDateKey } from '../utils/calendar'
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
  const [attendanceForm, setAttendanceForm] = useState({
    fecha: toLocalDateKey(new Date()),
    event_id: '',
    total_visitantes: '',
    total_servidores: '',
  })
  const [attendanceSubmitting, setAttendanceSubmitting] = useState(false)
  const [editingAttendanceId, setEditingAttendanceId] = useState<number | null>(null)
  // El formulario de asistencia se abre en una ventana: al registrar una nueva o al editar una.
  const [attendanceOpen, setAttendanceOpen] = useState(false)
  const resetAttendanceForm = () => {
    setEditingAttendanceId(null)
    setAttendanceForm({ fecha: toLocalDateKey(new Date()), event_id: '', total_visitantes: '', total_servidores: '' })
  }
  const closeAttendance = () => {
    setAttendanceOpen(false)
    resetAttendanceForm()
  }

  const worshipEvents = useMemo(
    () => events.filter((item) => item.is_worship),
    [events]
  )

  // Un reporte por culto: si el culto ya tiene uno, se edita en lugar de duplicarlo.
  const reportByEventId = useMemo(() => {
    const map = new Map<number, AttendanceSnapshot>()
    attendanceHistory.data.forEach((row) => {
      if (row.event_id) map.set(row.event_id, row)
    })
    return map
  }, [attendanceHistory.data])

  const handleSelectAttendanceEvent = (selectedEventId: string) => {
    if (!selectedEventId) {
      setEditingAttendanceId(null)
      setAttendanceForm({ ...attendanceForm, event_id: '' })
      return
    }
    const existing = reportByEventId.get(Number(selectedEventId))
    if (existing) {
      setEditingAttendanceId(existing.id)
      setAttendanceForm({
        fecha: existing.fecha,
        event_id: selectedEventId,
        total_visitantes: String(existing.total_visitantes),
        total_servidores: String(existing.total_servidores),
      })
      return
    }
    const selectedEvent = worshipEvents.find((item) => item.id === Number(selectedEventId))
    setEditingAttendanceId(null)
    setAttendanceForm({
      ...attendanceForm,
      event_id: selectedEventId,
      fecha: selectedEvent?.date ? dateKeyOf(selectedEvent.date) : attendanceForm.fecha,
    })
  }

  const formatEventLabel = (item: Event) => {
    const dateLabel = item.date ? formatShortDate(dateKeyOf(item.date)) : 'sin fecha'
    return `${dateLabel} · ${item.name}`
  }

  // Abajo siempre: las tarjetas son angostas y a la derecha la leyenda se cortaba ("solterc").
  const doughnutLegendPosition = 'bottom' as const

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
      setAttendanceOpen(false)
    } finally {
      setAttendanceSubmitting(false)
    }
  }

  return (
    <section className="section-grid">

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
                  plugins: {
                    legend: { position: doughnutLegendPosition, labels: { color: '#64748b', boxWidth: 10, boxHeight: 10, padding: 8, font: { size: 11 } } },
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

    <Panel
      title="Asistencia registrada"
      subtitle="Visitantes, servidores y total por fecha y evento."
      actions={
        <button
          className="primary"
          type="button"
          onClick={() => {
            resetAttendanceForm()
            setAttendanceOpen(true)
          }}
        >
          + Registrar asistencia
        </button>
      }
    >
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
                    setAttendanceOpen(true)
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
                    if (!(await confirmAction('¿Eliminar este reporte de asistencia?', 'Eliminar'))) return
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
    {attendanceOpen && (
      <FormDialog
        title={editingAttendanceId ? 'Editar asistencia' : 'Registrar asistencia'}
        hint="Elige el culto (o la fecha) y anota visitantes y servidores; el total se calcula solo."
        onClose={closeAttendance}
      >
            <form className="form" onSubmit={handleAttendanceSubmit}>
              {/* Primero el culto: si se elige uno, la fecha sale del culto y no se vuelve a pedir. */}
              <label className="field">
                Culto
                <select
                  className="input"
                  value={attendanceForm.event_id}
                  onChange={(event) => handleSelectAttendanceEvent(event.target.value)}
                >
                  <option value="">Sin culto asociado (indicar fecha)</option>
                  {worshipEvents.map((item) => (
                    <option key={`attendance-event-${item.id}`} value={item.id}>
                      {formatEventLabel(item)}
                      {reportByEventId.has(item.id) ? ' · ya registrado' : ''}
                    </option>
                  ))}
                </select>
              </label>
              {attendanceForm.event_id ? (
                <p className="field-hint">
                  Fecha del culto: {formatShortDate(attendanceForm.fecha)}
                  {editingAttendanceId ? ' · editando el reporte existente' : ''}
                </p>
              ) : (
                <label className="field">
                  Fecha
                  <input
                    className="input"
                    type="date"
                    value={attendanceForm.fecha}
                    onChange={(event) => setAttendanceForm({ ...attendanceForm, fecha: event.target.value })}
                    required
                  />
                </label>
              )}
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
                <button className="action-button ghost" type="button" onClick={closeAttendance}>
                  Cancelar
                </button>
              </div>
            </form>
      </FormDialog>
    )}
  </section>
  )
}

export default MetricsPanel
