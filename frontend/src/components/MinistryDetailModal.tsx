import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Ministry, Team, TeamRole, TeamMember, Person } from '../types'
import FloatingPanel from './FloatingPanel'

type MinistryDetailModalProps = {
  isOpen: boolean
  ministry: Ministry | null
  teams: Team[]
  teamRoles: TeamRole[]
  teamMembers: TeamMember[]
  people: Person[]
  teamsById: Map<number, Team>
  rolesById: Map<number, TeamRole>
  peopleById: Map<number, Person>
  membersByTeam: Map<number, TeamMember[]>
  onClose: () => void
  // onEdit: (ministry: Ministry) => void
  onDelete: (ministry: Ministry) => void
  onCreateTeam: (event: FormEvent<HTMLFormElement>, ministryId: number) => void
  onCreateRole: (event: FormEvent<HTMLFormElement>, ministryId: number) => void
  teamForm: { name: string; ministry_id: string; description: string }
  setTeamForm: (value: { name: string; ministry_id: string; description: string }) => void
  roleForm: { name: string; level: string; ministry_id: string }
  setRoleForm: (value: { name: string; level: string; ministry_id: string }) => void
}

type TabType = 'resumen' | 'equipos' | 'roles'

const MinistryDetailModal = ({
  isOpen,
  ministry,
  teams,
  teamRoles,
  rolesById,
  peopleById,
  membersByTeam,
  onClose,
  // onEdit,
  onDelete,
  onCreateTeam,
  onCreateRole,
  teamForm,
  setTeamForm,
  roleForm,
  setRoleForm,
}: MinistryDetailModalProps) => {
  const [activeTab, setActiveTab] = useState<TabType>('resumen')

  if (!ministry) return null

  const ministryTeams = teams.filter((t) => t.ministry_id === ministry.id)
  const ministryRoles = teamRoles.filter((r) => r.ministry_id === ministry.id)
  const totalMembers = ministryTeams.reduce((sum, team) => sum + (membersByTeam.get(team.id)?.length ?? 0), 0)

  const handleCreateTeamClick = (e: FormEvent<HTMLFormElement>) => {
    setTeamForm({ ...teamForm, ministry_id: String(ministry.id) })
    onCreateTeam(e, ministry.id)
  }

  const handleCreateRoleClick = (e: FormEvent<HTMLFormElement>) => {
    setRoleForm({ ...roleForm, ministry_id: String(ministry.id) })
    onCreateRole(e, ministry.id)
  }

  const panelActions = (
    <div style={{ display: 'flex', gap: '8px' }}>
      {/* <button
        className="action-button"
        onClick={() => onEdit(ministry)}
        type="button"
      >
        Editar
      </button> */}
      <button
        className="action-button danger"
        onClick={() => onDelete(ministry)}
        type="button"
      >
        Eliminar
      </button>
    </div>
  )

  return (
    <FloatingPanel
      isOpen={isOpen}
      title={ministry.name}
      onClose={onClose}
      actions={panelActions}
      size="large"
    >
      <div className="floating-panel__tabs">
        <button
          className={`floating-panel__tab ${activeTab === 'resumen' ? 'floating-panel__tab--active' : ''}`}
          onClick={() => setActiveTab('resumen')}
          type="button"
        >
          Resumen
        </button>
        <button
          className={`floating-panel__tab ${activeTab === 'equipos' ? 'floating-panel__tab--active' : ''}`}
          onClick={() => setActiveTab('equipos')}
          type="button"
        >
          Equipos ({ministryTeams.length})
        </button>
        <button
          className={`floating-panel__tab ${activeTab === 'roles' ? 'floating-panel__tab--active' : ''}`}
          onClick={() => setActiveTab('roles')}
          type="button"
        >
          Roles ({ministryRoles.length})
        </button>
      </div>

      {/* TAB: RESUMEN */}
      {activeTab === 'resumen' && (
        <div className="ministry-detail-summary">
          <div className="summary-grid">
            <div className="summary-card">
              <div className="summary-label">Descripción</div>
              <div className="summary-value">
                {ministry.description || 'Sin descripción registrada'}
              </div>
            </div>
            <div className="summary-card">
              <div className="summary-label">Total Equipos</div>
              <div className="summary-value">{ministryTeams.length}</div>
            </div>
            <div className="summary-card">
              <div className="summary-label">Total Miembros</div>
              <div className="summary-value">{totalMembers}</div>
            </div>
            <div className="summary-card">
              <div className="summary-label">Total Roles</div>
              <div className="summary-value">{ministryRoles.length}</div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: EQUIPOS */}
      {activeTab === 'equipos' && (
        <div className="ministry-detail-section">
          <div style={{ marginBottom: '20px' }}>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                handleCreateTeamClick(e)
                setTeamForm({ name: '', ministry_id: String(ministry.id), description: '' })
              }}
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr auto',
                gap: '12px',
                padding: '16px',
                backgroundColor: '#f9fafb',
                borderRadius: '8px',
                marginBottom: '16px',
              }}
            >
              <input
                className="input"
                type="text"
                placeholder="Nombre del equipo"
                value={teamForm.name}
                onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })}
                required
              />
              <input
                className="input"
                type="text"
                placeholder="Descripción (opcional)"
                value={teamForm.description}
                onChange={(e) => setTeamForm({ ...teamForm, description: e.target.value })}
              />
              <button className="action-button" type="submit">
                + Crear Equipo
              </button>
            </form>
          </div>

          {ministryTeams.length === 0 ? (
            <p style={{ color: '#9ca3af', textAlign: 'center', padding: '20px' }}>
              No hay equipos en este ministerio
            </p>
          ) : (
            <div className="teams-list">
              {ministryTeams.map((team) => {
                const members = membersByTeam.get(team.id) ?? []
                return (
                  <div
                    key={team.id}
                    style={{
                      padding: '12px',
                      border: '1px solid #e5e7eb',
                      borderRadius: '8px',
                      marginBottom: '8px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: '8px',
                      }}
                    >
                      <div>
                        <strong>{team.name}</strong>
                        <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#6b7280' }}>
                          {team.description || 'Sin descripción'}
                        </p>
                      </div>
                      <span
                        style={{
                          backgroundColor: '#dbeafe',
                          color: '#0369a1',
                          padding: '4px 12px',
                          borderRadius: '20px',
                          fontSize: '12px',
                          fontWeight: '500',
                        }}
                      >
                        {members.length} miembros
                      </span>
                    </div>
                    {members.length > 0 && (
                      <div
                        style={{
                          fontSize: '12px',
                          color: '#6b7280',
                          marginTop: '8px',
                          paddingTop: '8px',
                          borderTop: '1px solid #f3f4f6',
                        }}
                      >
                        {members.map((member) => (
                          <div key={member.id}>
                            • {peopleById.get(member.person_id)?.name || 'Persona no encontrada'}
                            {member.role_id && ` (${rolesById.get(member.role_id)?.name || 'Rol desconocido'})`}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB: ROLES */}
      {activeTab === 'roles' && (
        <div className="ministry-detail-section">
          <div style={{ marginBottom: '20px' }}>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                handleCreateRoleClick(e)
                setRoleForm({ name: '', level: '', ministry_id: String(ministry.id) })
              }}
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr auto',
                gap: '12px',
                padding: '16px',
                backgroundColor: '#f9fafb',
                borderRadius: '8px',
                marginBottom: '16px',
              }}
            >
              <input
                className="input"
                type="text"
                placeholder="Nombre del rol"
                value={roleForm.name}
                onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })}
                required
              />
              <input
                className="input"
                type="number"
                placeholder="Nivel (opcional)"
                value={roleForm.level}
                onChange={(e) => setRoleForm({ ...roleForm, level: e.target.value })}
              />
              <button className="action-button" type="submit">
                + Crear Rol
              </button>
            </form>
          </div>

          {ministryRoles.length === 0 ? (
            <p style={{ color: '#9ca3af', textAlign: 'center', padding: '20px' }}>
              No hay roles definidos en este ministerio
            </p>
          ) : (
            <div className="roles-list">
              {ministryRoles.map((role) => (
                <div
                  key={role.id}
                  style={{
                    padding: '12px',
                    border: '1px solid #e5e7eb',
                    borderRadius: '8px',
                    marginBottom: '8px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <div>
                    <strong>{role.name}</strong>
                    {role.level && <span style={{ marginLeft: '8px', color: '#6b7280' }}>Nivel {role.level}</span>}
                  </div>
                  <span
                    style={{
                      backgroundColor: '#f0fdf4',
                      color: '#166534',
                      padding: '4px 12px',
                      borderRadius: '20px',
                      fontSize: '12px',
                    }}
                  >
                    ID: {role.id}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </FloatingPanel>
  )
}

export default MinistryDetailModal
