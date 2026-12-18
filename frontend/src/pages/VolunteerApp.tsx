// App de Voluntarios: su propio frontend (VITE_APP_VARIANT=volunteers, p. ej. voluntarios.cdd).
// Muestra a cada persona sus turnos y los eventos de sus equipos, y le deja confirmar asistencia.
import AdminSidebar from '../components/AdminSidebar'
import MyAgenda from '../components/MyAgenda'
import ErrorBoundary from '../components/ErrorBoundary'

const VolunteerApp = ({ onLogout }: { onLogout: () => void }) => (
  <div className="app">
    <AdminSidebar
      activeSection="agenda"
      visibleSections={['agenda']}
      setActiveSection={() => undefined}
      onLogout={onLogout}
      title="Voluntarios"
      subtitle="Mis equipos y eventos"
    />
    <main className="main">
      <ErrorBoundary scope="section">
        <MyAgenda />
      </ErrorBoundary>
    </main>
  </div>
)

export default VolunteerApp
