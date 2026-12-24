import FloatingPanel from './FloatingPanel'

type PersonDetailModalProps = {
  isOpen: boolean
  person: {
    name: string
    status?: string
    gender?: string
    age: number | string
    marital_status?: string
    phone?: string
    email?: string
    ministry: string
    team: string
    role: string
    courses: string
  } | null
  onClose: () => void
  onEdit?: () => void
}

const PersonDetailModal = ({ isOpen, person, onClose, onEdit }: PersonDetailModalProps) => {
  if (!person) return null

  const coursesList =
    person.courses && person.courses !== 'Sin cursos asignados'
      ? person.courses.split(',').map((c) => c.trim()).filter(Boolean)
      : []

  return (
    <FloatingPanel
      isOpen={isOpen}
      title={person.name}
      onClose={onClose}
      size="medium"
      actions={
        onEdit ? (
          <button className="action-button" type="button" onClick={onEdit}>
            Editar ficha
          </button>
        ) : undefined
      }
    >
      <div className="person-detail-grid">
        <section className="detail-section">
          <h4>Información Personal</h4>
          <div className="detail-row">
            <span className="label">Estado</span>
            <span className="value">{person.status || '—'}</span>
          </div>
          <div className="detail-row">
            <span className="label">Sexo</span>
            <span className="value">{person.gender || '—'}</span>
          </div>
          <div className="detail-row">
            <span className="label">Edad</span>
            <span className="value">{person.age || '—'}</span>
          </div>
          <div className="detail-row">
            <span className="label">Estado Civil</span>
            <span className="value">{person.marital_status || '—'}</span>
          </div>
        </section>

        <section className="detail-section">
          <h4>Contacto</h4>
          <div className="detail-row">
            <span className="label">Teléfono</span>
            <span className="value">{person.phone || '—'}</span>
          </div>
          <div className="detail-row">
            <span className="label">Correo</span>
            <span className="value">{person.email || '—'}</span>
          </div>
        </section>

        <section className="detail-section">
          <h4>Participación</h4>
          <div className="detail-row">
            <span className="label">Ministerio</span>
            <span className="value">{person.ministry || 'Sin ministerio'}</span>
          </div>
          <div className="detail-row">
            <span className="label">Equipo</span>
            <span className="value">{person.team || 'Sin equipo'}</span>
          </div>
          <div className="detail-row">
            <span className="label">Rol</span>
            <span className="value">{person.role || 'Sin rol'}</span>
          </div>
        </section>

        {coursesList.length > 0 && (
          <section className="detail-section">
            <h4>Cursos de Discipulado</h4>
            <ul className="course-list">
              {coursesList.map((course, i) => (
                <li key={`${person.name}-course-${i}`}>{course}</li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </FloatingPanel>
  )
}

export default PersonDetailModal
