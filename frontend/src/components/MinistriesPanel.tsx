import { useState } from 'react'
import type { Ministry, Team, TeamRole, TeamMember, Person } from '../types'
import Panel from './Panel'
import MinistryDetailModal from './MinistryDetailModal'
import CreateMinistryModal from './CreateMinistryModal'

type MinistriesPanelProps = {
  ministries: Ministry[]
  ministriesLoading: boolean
  ministriesError?: string | null
  teams: Team[]
  teamRoles: TeamRole[]
  teamMembers: TeamMember[]
  people: Person[]
  teamsById: Map<number, Team>
  rolesById: Map<number, TeamRole>
  peopleById: Map<number, Person>
  membersByTeam: Map<number, TeamMember[]>
  handleDeleteMinistry: (ministry: Ministry) => void
  ministryForm: { name: string; description: string; parent_id: string }
  setMinistryForm: (value: { name: string; description: string; parent_id: string }) => void
  teamForm: { name: string; ministry_id: string; description: string }
  setTeamForm: (value: { name: string; ministry_id: string; description: string }) => void
  ministryRoleForm: { name: string; level: string; ministry_id: string }
  setMinistryRoleForm: (value: { name: string; level: string; ministry_id: string }) => void
  handleCreateMinistry: (event: React.FormEvent<HTMLFormElement>) => void
  handleCreateTeam: (event: React.FormEvent<HTMLFormElement>, ministryId?: number) => void
  handleCreateMinistryRole: (event: React.FormEvent<HTMLFormElement>, ministryId?: number) => void
  onMembersChanged: () => void
}

const MinistriesPanel = ({
  ministries,
  ministriesLoading,
  ministriesError,
  teams,
  teamRoles,
  teamMembers,
  people,
  teamsById,
  rolesById,
  peopleById,
  membersByTeam,
  handleDeleteMinistry,
  ministryForm,
  setMinistryForm,
  teamForm,
  setTeamForm,
  ministryRoleForm,
  setMinistryRoleForm,
  handleCreateMinistry,
  handleCreateTeam,
  handleCreateMinistryRole,
  onMembersChanged,
}: MinistriesPanelProps) => {
  const [selectedMinistry, setSelectedMinistry] = useState<Ministry | null>(null)
  const [isCreateMinistryOpen, setIsCreateMinistryOpen] = useState(false)

  return (
    <>
      <section className="section-grid">
        <Panel
          title="Ministerios y Voluntarios"
          subtitle="Gestiona ministerios, equipos, roles y miembros."
          className="module-panel--full"
        >
          <div style={{ marginBottom: '20px' }}>
            <button
              className="primary"
              type="button"
              onClick={() => setIsCreateMinistryOpen(true)}
            >
              + Crear Ministerio
            </button>
          </div>
          {ministriesLoading ? (
            <div className="table-row loading">Cargando ministerios...</div>
          ) : ministries.length === 0 ? (
            <div className="table-row loading">{ministriesError ?? 'Aún no hay ministerios registrados.'}</div>
          ) : (
            <div className="ministry-grid">
              {ministries.map((ministry) => {
                const ministryTeams = teams.filter((t) => t.ministry_id === ministry.id)
                const totalMembers = ministryTeams.reduce(
                  (sum, team) => sum + (membersByTeam.get(team.id)?.length ?? 0),
                  0
                )
                return (
                  <button
                    key={ministry.id}
                    className="ministry-card-button"
                    onClick={() => setSelectedMinistry(ministry)}
                    type="button"
                  >
                    <div className="ministry-card">
                      <div className="ministry-card__header">
                        <h4>{ministry.name}</h4>
                      </div>
                      <p className="ministry-card__description">
                        {ministry.description ?? 'Sin descripción registrada'}
                      </p>
                      <div className="ministry-card__stats">
                        <span className="stat">
                          <strong>{ministryTeams.length}</strong> equipos
                        </span>
                        <span className="stat">
                          <strong>{totalMembers}</strong> miembros
                        </span>
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </Panel>
      </section>

      {/* Modal para crear ministerio */}
      <CreateMinistryModal
        isOpen={isCreateMinistryOpen}
        onClose={() => setIsCreateMinistryOpen(false)}
        ministryForm={ministryForm}
        setMinistryForm={setMinistryForm}
        ministries={ministries}
        handleCreateMinistry={handleCreateMinistry}
      />

      {/* Modal para detalles de ministerio */}
      <MinistryDetailModal
        isOpen={selectedMinistry !== null}
        ministry={selectedMinistry}
        teams={teams}
        teamRoles={teamRoles}
        teamMembers={teamMembers}
        people={people}
        teamsById={teamsById}
        rolesById={rolesById}
        peopleById={peopleById}
        membersByTeam={membersByTeam}
        onClose={() => setSelectedMinistry(null)}
        onMembersChanged={onMembersChanged}
        // onEdit={handleStartEditMinistry}
        onDelete={handleDeleteMinistry}
        onCreateTeam={handleCreateTeam}
        onCreateRole={handleCreateMinistryRole}
        teamForm={teamForm}
        setTeamForm={setTeamForm}
        roleForm={ministryRoleForm}
        setRoleForm={setMinistryRoleForm}
      />
    </>
  )
}


export default MinistriesPanel

