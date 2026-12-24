import { useState } from 'react'

type Section =
  | 'resumen'
  | 'usuarios'
  | 'ministerios'
  | 'seguimiento'
  | 'consejerias'
  | 'calendario'
  | 'metricas'
  | 'mapa'
  | 'proveedores'
  | 'voluntarios'
  | 'agenda'
  | 'comunicados'
  | 'equipos'
  | 'consejeria'

type AdminSidebarProps = {
  activeSection: Section
  visibleSections?: Section[]
  setActiveSection: (section: Section) => void
  onLogout: () => void
  title?: string
  subtitle?: string
}

const AdminSidebar = ({
  activeSection,
  visibleSections,
  setActiveSection,
  onLogout,
  title = 'Administración',
  subtitle = 'Gestión integral',
}: AdminSidebarProps) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false)

  const handleSectionChange = (section: Section) => {
    setActiveSection(section)
    setIsMenuOpen(false)
  }

  const handleLogout = () => {
    setIsMenuOpen(false)
    onLogout()
  }

  const items = [
    { key: 'resumen', label: 'Resumen' },
    { key: 'usuarios', label: 'Usuarios' },
    { key: 'ministerios', label: 'Ministerios' },
    { key: 'seguimiento', label: 'Seguimiento' },
    { key: 'consejerias', label: 'Consejerías' },
    { key: 'calendario', label: 'Calendario' },
    { key: 'metricas', label: 'Métricas' },
    { key: 'mapa', label: 'Mapa' },
    { key: 'proveedores', label: 'Proveedores' },
    { key: 'voluntarios', label: 'Turnos' },
    { key: 'agenda', label: 'Mi agenda' },
    { key: 'comunicados', label: 'Comunicados' },
    { key: 'equipos', label: 'Mis equipos' },
    { key: 'consejeria', label: 'Consejería' },
  ].filter((item) => !visibleSections || visibleSections.includes(item.key as Section))

  return (
    <aside className={`sidebar ${isMenuOpen ? 'is-open' : ''}`}>
      <div className="sidebar-top">
        <div className="brand">
          <div className="brand-badge">IC</div>
          <div>
            <h1>{title}</h1>
            <p>{subtitle}</p>
          </div>
        </div>
        <button
          type="button"
          className={`sidebar-toggle ${isMenuOpen ? 'is-open' : ''}`}
          onClick={() => setIsMenuOpen((prev) => !prev)}
          aria-expanded={isMenuOpen}
          aria-label="Abrir menú"
        >
          ☰
        </button>
      </div>

      <div className="sidebar-collapsible">
        <nav className="section-tabs">
          {items.map((item) => (
            <button
              key={item.key}
              className={activeSection === item.key ? 'active' : ''}
              onClick={() => handleSectionChange(item.key as Section)}
              type="button"
            >
              {item.label}
            </button>
          ))}
        </nav>
        <button className="action-button danger sidebar-logout" onClick={handleLogout} type="button">
          Cerrar sesión
        </button>
      </div>
    </aside>
  )
}

export type { Section as AdminSection }
export default AdminSidebar
