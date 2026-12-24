// App de Voluntarios: su propio frontend (VITE_APP_VARIANT=volunteers, p. ej. voluntarios.cdd).
// Cada persona ve su agenda, los comunicados que le tocan, sus equipos y puede pedir una consejería.
// Quien lidera un equipo crea eventos y comunicados para él y ajusta los roles, sin entrar a
// Administración.
import { useEffect, useState } from 'react'
import AdminSidebar from '../components/AdminSidebar'
import CounselingRequests from '../components/CounselingRequests'
import ErrorBoundary from '../components/ErrorBoundary'
import LeaderTeams from '../components/LeaderTeams'
import MyAgenda from '../components/MyAgenda'
import VolunteerAnnouncements from '../components/VolunteerAnnouncements'
import { useSectionHash } from '../hooks/useSectionHash'
import { fetchMyTeams, type MyTeams } from '../services/volunteer'

type Section = 'agenda' | 'comunicados' | 'equipos' | 'consejeria'
const SECTIONS: Section[] = ['agenda', 'comunicados', 'equipos', 'consejeria']

const VolunteerApp = ({ onLogout }: { onLogout: () => void }) => {
  const [section, setSection] = useSectionHash<Section>(SECTIONS, 'agenda')
  const [teams, setTeams] = useState<MyTeams | null>(null)

  useEffect(() => {
    fetchMyTeams()
      .then(setTeams)
      .catch(() => setTeams({ linked: false, person_id: null, teams: [], leads_any: false }))
  }, [])

  const ledTeams = teams?.teams.filter((team) => team.leads) ?? []

  return (
    <div className="app">
      <AdminSidebar
        activeSection={section}
        visibleSections={SECTIONS}
        setActiveSection={(next) => setSection(next as Section)}
        onLogout={onLogout}
        title="Voluntarios"
        subtitle={teams?.leads_any ? 'Mis equipos y eventos · Líder' : 'Mis equipos y eventos'}
      />
      <main className="main">
        <ErrorBoundary scope="section" key={section}>
          {section === 'agenda' && <MyAgenda />}
          {section === 'comunicados' && <VolunteerAnnouncements ledTeams={ledTeams} />}
          {section === 'equipos' &&
            (teams ? (
              <LeaderTeams teams={teams.teams} personId={teams.person_id} />
            ) : (
              <div className="loading">Cargando tus equipos…</div>
            ))}
          {section === 'consejeria' && <CounselingRequests />}
        </ErrorBoundary>
      </main>
    </div>
  )
}

export default VolunteerApp
