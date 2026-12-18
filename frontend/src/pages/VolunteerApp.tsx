// App de Voluntarios: se abre en el build de administración para quien tiene el rol de voluntario
// y no el de administración. Solo muestra "Mi agenda".
import AdminSidebar from '../components/AdminSidebar'
import MyAgenda from '../components/MyAgenda'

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
      <MyAgenda />
    </main>
  </div>
)

export default VolunteerApp
