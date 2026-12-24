import SearchSelect from './SearchSelect'
import { confirmAction } from '../utils/confirm'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import Panel from './Panel'
import GenericTable from './GenericTable'
import {
  useUsers,
  useRoles,
  usePermissions,
  useRolePermissions,
  useAddRolePermission,
  useRemoveRolePermission,
  useCreateUser,
  useUpdateUser,
  useDeleteUser,
  useInvitations,
  useCreateInvitation,
  useRevokeInvitation,
  type User,
  type Role,
  type Permission,
  type Invitation,
  type CreatedInvitation,
} from '../services/users'
import {
  CURRENT_APP_VARIANT,
  buildUrl,
  fetchJson,
  getAppBaseUrl,
  buildForVariant,
  getRoleVariant,
  isMusicAdminRole,
  MODULE_PERMISSION_OPTIONS,
  VIEW_OPTIONS,
  type AppVariant,
} from '../services/api'

// ── Types ──────────────────────────────────────────────────────────────────────

type FormState = {
  username: string
  email: string
  password: string
  personId: number | null
  active: boolean
  roleIds: number[]
  permissionIds: number[]
}

type PersonOption = { id: number; name: string; email?: string | null }

/** Personas para vincular una cuenta con su ficha (ordenadas por nombre). */
const usePersonOptions = (): PersonOption[] => {
  const [people, setPeople] = useState<PersonOption[]>([])
  useEffect(() => {
    let alive = true
    fetchJson<PersonOption[]>(buildUrl('people', '/people'))
      .then((rows) => {
        if (alive) setPeople([...rows].sort((a, b) => a.name.localeCompare(b.name, 'es')))
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])
  return people
}

const emptyForm = (): FormState => ({
  username: '',
  email: '',
  password: '',
  personId: null,
  active: true,
  roleIds: [],
  permissionIds: [],
})

// ── Modal ──────────────────────────────────────────────────────────────────────

type UserModalProps = {
  title: string
  form: FormState
  roles: Role[]
  permissions: Permission[]
  setForm: (f: FormState) => void
  people: PersonOption[]
  error: string | null
  loading: boolean
  isEdit: boolean
  onSubmit: (e: FormEvent) => void
  onClose: () => void
}

const variantLabelMap: Record<AppVariant, string> = {
  admin: 'Administración',
  music: 'Músicos',
  volunteers: 'Voluntarios',
}

const roleLabel = (roleName: string) => {
  const variant = getRoleVariant(roleName)
  if (variant === 'admin') return 'Administración'
  if (isMusicAdminRole(roleName)) return 'Músicos (admin)'
  if (variant === 'music') return 'Músicos'
  if (variant === 'volunteers') return 'Voluntarios'
  return roleName
}

// ── Accesos (vistas y módulos), compartido por "Crear usuario" e "Invitar" ─────────

type AccessPickerProps = {
  roles: Role[]
  permissions: Permission[]
  roleIds: number[]
  permissionIds: number[]
  onChange: (roleIds: number[], permissionIds: number[]) => void
}

const AccessPicker = ({ roles, permissions, roleIds, permissionIds, onChange }: AccessPickerProps) => {
  const roleByVariant = VIEW_OPTIONS.reduce<Record<AppVariant, Role | null>>((acc, option) => {
    const matches = roles.filter((role) => getRoleVariant(role.name) === option.variant)
    const exact = matches.find((role) => role.name.trim().toLowerCase() === option.variant)
    acc[option.variant] = exact ?? matches[0] ?? null
    return acc
  }, { admin: null, music: null, volunteers: null })

  const permissionByName = new Map(permissions.map((permission) => [permission.name.toLowerCase(), permission]))

  return (
    <>
      <div className="field">
        <span>Vistas con acceso</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {VIEW_OPTIONS.map((option) => {
            const role = roleByVariant[option.variant]
            if (!role) return null
            const checked = roleIds.includes(role.id)
            return (
              <label
                key={option.variant}
                className="module-chip"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  cursor: 'pointer',
                  background: checked ? 'rgba(34,197,94,.14)' : undefined,
                  borderColor: checked ? '#86efac' : undefined,
                }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => {
                    const nextRoleIds = checked
                      ? roleIds.filter((roleId) => roleId !== role.id)
                      : [...roleIds, role.id]
                    // Al activar una vista se marcan todos sus módulos; luego se pueden quitar.
                    const variantPermissions = MODULE_PERMISSION_OPTIONS[option.variant]
                      .map((item) => permissionByName.get(item.permissionName)?.id)
                      .filter((permissionId): permissionId is number => Boolean(permissionId))
                    const nextPermissionIds = checked
                      ? permissionIds.filter((permissionId) => !variantPermissions.includes(permissionId))
                      : [...new Set([...permissionIds, ...variantPermissions])]
                    onChange(nextRoleIds, nextPermissionIds)
                  }}
                />
                {option.label}
              </label>
            )
          })}
        </div>
      </div>
      {VIEW_OPTIONS.map((option) => {
        const role = roleByVariant[option.variant]
        const enabled = Boolean(role && roleIds.includes(role.id))
        if (!enabled || MODULE_PERMISSION_OPTIONS[option.variant].length === 0) return null
        return (
          <div className="field" key={`permissions-${option.variant}`}>
            <span>Módulos de {variantLabelMap[option.variant]}</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {MODULE_PERMISSION_OPTIONS[option.variant].map((optionPermission) => {
                const permission = permissionByName.get(optionPermission.permissionName)
                if (!permission) return null
                const checked = permissionIds.includes(permission.id)
                return (
                  <label
                    key={optionPermission.permissionName}
                    className="module-chip"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      cursor: 'pointer',
                      background: checked ? 'rgba(59,130,246,.14)' : undefined,
                      borderColor: checked ? '#93c5fd' : undefined,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const nextPermissionIds = checked
                          ? permissionIds.filter((permissionId) => permissionId !== permission.id)
                          : [...permissionIds, permission.id]
                        onChange(roleIds, nextPermissionIds)
                      }}
                    />
                    {optionPermission.label}
                  </label>
                )
              })}
            </div>
          </div>
        )
      })}
    </>
  )
}

const UserModal = ({
  title,
  form,
  roles,
  permissions,
  setForm,
  people,
  error,
  loading,
  isEdit,
  onSubmit,
  onClose,
}: UserModalProps) => {
  return (
  <div className="modal-backdrop" onClick={onClose}>
    <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
      <div className="modal-header">
        <h3>{title}</h3>
        <button className="action-button ghost" type="button" onClick={onClose} aria-label="Cerrar" data-dialog-close>✕</button>
      </div>
      <form className="form" onSubmit={onSubmit}>
        <label className="field">
          Usuario (o correo como username)
          <input
            className="input"
            type="text"
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
            placeholder="usuario o correo"
            required
          />
        </label>
        <label className="field">
          Correo electrónico
          <input
            className="input"
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder="correo@ejemplo.com"
            required
          />
        </label>
        <label className="field">
          {isEdit ? 'Nueva contraseña (dejar vacío para no cambiar)' : 'Contraseña'}
          <input
            className="input"
            type="password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            placeholder={isEdit ? '••••••••' : 'Mínimo 8 caracteres'}
            required={!isEdit}
          />
        </label>
        <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <input
            type="checkbox"
            checked={form.active}
            onChange={(e) => setForm({ ...form, active: e.target.checked })}
          />
          Cuenta activa
        </label>
        <SearchSelect
          label="Ficha de persona"
          options={people.map((person) => ({ value: String(person.id), label: person.name, hint: person.email ?? '' }))}
          value={form.personId ? String(form.personId) : ''}
          onChange={(personId) => setForm({ ...form, personId: personId ? Number(personId) : null })}
          placeholder="Sin vincular: escribe el nombre para buscarla"
          emptyLabel="Sin vincular"
          help={
            <span className="demo-meta">
              Con la ficha, la persona ve en «Mi agenda» los eventos de sus equipos y ministerios.
            </span>
          }
        />
        <AccessPicker
          roles={roles}
          permissions={permissions}
          roleIds={form.roleIds}
          permissionIds={form.permissionIds}
          onChange={(roleIds, permissionIds) => setForm({ ...form, roleIds, permissionIds })}
        />
        {error && <div className="notice notice--error">{error}</div>}
        <div className="row-actions">
          <button className="primary" type="submit" disabled={loading}>
            {loading ? 'Guardando…' : isEdit ? 'Guardar cambios' : 'Crear usuario'}
          </button>
          <button className="action-button ghost" type="button" onClick={onClose} disabled={loading}>
            Cancelar
          </button>
        </div>
      </form>
    </div>
  </div>
)}

// ── Delete confirm ─────────────────────────────────────────────────────────────

type DeleteConfirmProps = {
  user: User
  loading: boolean
  error: string | null
  onConfirm: () => void
  onCancel: () => void
}

const DeleteConfirm = ({ user, loading, error, onConfirm, onCancel }: DeleteConfirmProps) => (
  <div className="modal-backdrop" onClick={onCancel}>
    <div className="modal" role="dialog" aria-modal="true" aria-label="Eliminar usuario" onClick={(e) => e.stopPropagation()}>
      <div className="modal-header">
        <h3>Eliminar usuario</h3>
        <button className="action-button ghost" type="button" onClick={onCancel} aria-label="Cerrar" data-dialog-close>✕</button>
      </div>
      <p style={{ margin: '12px 0' }}>
        ¿Confirmas que deseas eliminar a <strong>{user.username}</strong> ({user.email})?
        Esta acción no se puede deshacer.
      </p>
      {error && <div className="notice notice--error">{error}</div>}
      <div className="row-actions">
        <button className="action-button danger" type="button" onClick={onConfirm} disabled={loading}>
          {loading ? 'Eliminando…' : 'Sí, eliminar'}
        </button>
        <button className="action-button ghost" type="button" onClick={onCancel} disabled={loading}>
          Cancelar
        </button>
      </div>
    </div>
  </div>
)

type RolePermissionsPanelProps = {
  musicRole: Role | null
  permissions: Permission[]
}

/** Un bloque por cada rol de música: músico y músico con permisos de administración. */
const MusicRolesPermissions = ({ roles, permissions }: { roles: Role[]; permissions: Permission[] }) => {
  const musicRoles = roles.filter((role) => getRoleVariant(role.name) === 'music')
  if (musicRoles.length === 0) return <RolePermissionsPanel musicRole={null} permissions={permissions} />
  return (
    <>
      {musicRoles.map((role) => (
        <RolePermissionsPanel key={role.id} musicRole={role} permissions={permissions} />
      ))}
    </>
  )
}

const RolePermissionsPanel = ({ musicRole, permissions }: RolePermissionsPanelProps) => {
  const { data: musicRolePermissions = [], isLoading, error } = useRolePermissions(musicRole?.id ?? null)
  const addRolePermission = useAddRolePermission()
  const removeRolePermission = useRemoveRolePermission()
  const permissionByName = useMemo(
    () => new Map(permissions.map((permission) => [permission.name.toLowerCase(), permission])),
    [permissions]
  )
  const assignedPermissionIds = useMemo(
    () => new Set(musicRolePermissions.map((permission) => permission.id)),
    [musicRolePermissions]
  )

  const togglePermission = async (permissionId: number, checked: boolean) => {
    if (!musicRole) return
    if (checked) {
      await removeRolePermission.mutateAsync({ roleId: musicRole.id, permissionId })
    } else {
      await addRolePermission.mutateAsync({ roleId: musicRole.id, permissionId })
    }
  }

  return (
    <Panel
      title={musicRole && isMusicAdminRole(musicRole.name) ? 'Módulos de música · Músicos (admin)' : 'Módulos de música · Músicos'}
      subtitle={
        musicRole && isMusicAdminRole(musicRole.name)
          ? 'Permisos del rol de músico con permisos de administración: quien lo tiene crea el rol mensual.'
          : 'Permisos del rol Músicos: lo que ve cada músico en la app de música.'
      }
      className="module-panel--full"
    >
      {!musicRole ? (
        <div className="table-row loading">No existe un rol de músicos configurado.</div>
      ) : (
        <>
          <div className="field">
            <span>Rol activo</span>
            <div className="module-chip">{musicRole.name}</div>
          </div>
          <div className="field">
            <span>Permisos del módulo</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {MODULE_PERMISSION_OPTIONS.music.map((optionPermission) => {
                const permission = permissionByName.get(optionPermission.permissionName)
                if (!permission) return null
                const checked = assignedPermissionIds.has(permission.id)
                const busy = addRolePermission.isPending || removeRolePermission.isPending
                return (
                  <label
                    key={optionPermission.permissionName}
                    className="module-chip"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      cursor: busy ? 'not-allowed' : 'pointer',
                      background: checked ? 'rgba(59,130,246,.14)' : undefined,
                      borderColor: checked ? '#93c5fd' : undefined,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={busy}
                      onChange={() => {
                        void togglePermission(permission.id, checked)
                      }}
                    />
                    {optionPermission.label}
                  </label>
                )
              })}
            </div>
          </div>
          <div className="field">
            <span>Permisos efectivos</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {isLoading ? (
                <span className="module-chip">Cargando…</span>
              ) : assignedPermissionIds.size === 0 ? (
                <span className="module-chip">Sin permisos asignados</span>
              ) : (
                musicRolePermissions.map((permission) => (
                  <span key={permission.id} className="module-chip">
                    {permission.name}
                  </span>
                ))
              )}
            </div>
          </div>
          {error && <div className="notice notice--error">Error al cargar permisos del rol.</div>}
        </>
      )}
    </Panel>
  )
}

// ── Invitaciones ───────────────────────────────────────────────────────────────

const INVITATION_STATUS_LABELS: Record<Invitation['status'], string> = {
  pendiente: 'Pendiente',
  usada: 'Usada',
  vencida: 'Vencida',
  revocada: 'Anulada',
}

const formatInvitationDate = (value: string | null) => {
  if (!value) return '—'
  const date = new Date(`${value}Z`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** El enlace abre la app que corresponde: si la invitación es solo para Músicos, la app de músicos. */
const invitationLink = (invitation: Pick<Invitation, 'roles'> & { code: string }) => {
  const variants = invitation.roles
    .map((role) => getRoleVariant(role.name))
    .filter((variant): variant is AppVariant => Boolean(variant))
  const builds = variants.map(buildForVariant)
  const target = builds.length === 0 || builds.includes(CURRENT_APP_VARIANT) ? CURRENT_APP_VARIANT : builds[0]
  const url = new URL(`${getAppBaseUrl(target)}/`)
  url.searchParams.set('invitacion', invitation.code)
  return url.toString()
}

type InvitationsPanelProps = {
  roles: Role[]
  permissions: Permission[]
}

const InvitationsPanel = ({ roles, permissions }: InvitationsPanelProps) => {
  const { data: invitations = [], isLoading, error: fetchError } = useInvitations()
  const createInvitation = useCreateInvitation()
  const revokeInvitation = useRevokeInvitation()

  const [email, setEmail] = useState('')
  const [days, setDays] = useState(7)
  const [roleIds, setRoleIds] = useState<number[]>([])
  const [permissionIds, setPermissionIds] = useState<number[]>([])
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<CreatedInvitation | null>(null)
  const [copied, setCopied] = useState(false)
  const [showUsed, setShowUsed] = useState(false)

  const visible = invitations.filter((item) => showUsed || item.status === 'pendiente')
  const hiddenCount = invitations.length - invitations.filter((item) => item.status === 'pendiente').length

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setCopied(false)
    if (roleIds.length === 0) {
      setError('Elige al menos una vista (Administración o Músicos).')
      return
    }
    try {
      const result = await createInvitation.mutateAsync({
        email: email.trim() || null,
        role_ids: roleIds,
        permission_ids: permissionIds,
        expires_in_days: days,
      })
      setCreated(result)
      setEmail('')
      setRoleIds([])
      setPermissionIds([])
    } catch (err: unknown) {
      setError(parseError(err))
    }
  }

  const copyLink = async () => {
    if (!created) return
    try {
      await navigator.clipboard.writeText(invitationLink(created))
      setCopied(true)
    } catch {
      setCopied(false)
      setError('No se pudo copiar automáticamente: selecciona el enlace y cópialo.')
    }
  }

  const accessLabel = (item: Invitation) =>
    item.roles.length ? item.roles.map((role) => roleLabel(role.name)).join(', ') : 'Sin vista'

  return (
    <Panel
      title="Invitaciones"
      subtitle="Nadie puede registrarse por su cuenta: envía una invitación y la persona elige su contraseña. Cada enlace sirve una vez."
      className="module-panel--full"
    >
      <div className="invitations-layout">
        <form className="form invitations-form" onSubmit={handleCreate}>
          <label className="field">
            Correo de la persona (opcional)
            <input
              className="input"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Si lo indicas, solo esa persona podrá usarla"
              autoComplete="off"
            />
          </label>
          <AccessPicker
            roles={roles}
            permissions={permissions}
            roleIds={roleIds}
            permissionIds={permissionIds}
            onChange={(nextRoleIds, nextPermissionIds) => {
              setRoleIds(nextRoleIds)
              setPermissionIds(nextPermissionIds)
            }}
          />
          <label className="field">
            Vence en
            <select className="input" value={days} onChange={(event) => setDays(Number(event.target.value))}>
              <option value={1}>1 día</option>
              <option value={3}>3 días</option>
              <option value={7}>7 días</option>
              <option value={14}>14 días</option>
              <option value={30}>30 días</option>
            </select>
          </label>
          {error && <div className="notice notice--error" role="alert">{error}</div>}
          <div className="row-actions">
            <button className="primary" type="submit" disabled={createInvitation.isPending}>
              {createInvitation.isPending ? 'Creando…' : 'Crear invitación'}
            </button>
          </div>
        </form>

        {created && (
          <div className="invitation-created" role="status">
            <strong>Invitación lista{created.email ? ` para ${created.email}` : ''}</strong>
            <p>
              Envía este enlace por WhatsApp o correo. Solo se muestra ahora: si lo pierdes, anula esta
              invitación y crea otra.
            </p>
            <div className="invitation-created__link">
              <input
                className="input"
                readOnly
                value={invitationLink(created)}
                onFocus={(event) => event.target.select()}
                aria-label="Enlace de invitación"
              />
              <button className="action-button" type="button" onClick={copyLink}>
                {copied ? 'Copiado ✓' : 'Copiar enlace'}
              </button>
            </div>
            <small className="field-hint">
              Código: <code>{created.code}</code> · vence el {formatInvitationDate(created.expires_at)}. También
              sirve pegándolo en “Usar mi invitación” al iniciar sesión.
            </small>
          </div>
        )}
      </div>

      {fetchError && <div className="notice notice--error">Error al cargar invitaciones</div>}

      <GenericTable<Invitation>
        className="invitations-table"
        loading={isLoading}
        emptyMessage={showUsed ? 'Todavía no hay invitaciones.' : 'No hay invitaciones pendientes.'}
        rows={visible}
        columns={[
          { key: 'email', label: 'Para', render: (value) => (value as string | null) || 'Cualquier correo' },
          { key: 'roles', label: 'Accesos', render: (_, row) => accessLabel(row) },
          {
            key: 'status',
            label: 'Estado',
            render: (_, row) => (
              <span className={`module-chip invitation-status invitation-status--${row.status}`}>
                {INVITATION_STATUS_LABELS[row.status]}
                {row.status === 'usada' && row.used_by ? ` · ${row.used_by}` : ''}
              </span>
            ),
          },
          { key: 'expires_at', label: 'Vence', render: (value) => formatInvitationDate(value as string) },
          {
            key: 'id',
            label: 'Acciones',
            render: (_, row) =>
              row.status === 'pendiente' ? (
                <button
                  className="action-button danger"
                  type="button"
                  disabled={revokeInvitation.isPending}
                  onClick={async () => {
                    if (await confirmAction('¿Anular esta invitación? El enlace dejará de funcionar.', 'Anular')) {
                      revokeInvitation.mutate(row.id)
                    }
                  }}
                  style={{ fontSize: '0.82rem', padding: '4px 10px' }}
                >
                  Anular
                </button>
              ) : null,
          },
        ]}
      />
      {hiddenCount > 0 && (
        <button className="action-button ghost" type="button" onClick={() => setShowUsed((value) => !value)}>
          {showUsed ? 'Ver solo pendientes' : `Ver también usadas, vencidas y anuladas (${hiddenCount})`}
        </button>
      )}
    </Panel>
  )
}

// ── Panel principal ────────────────────────────────────────────────────────────

const AdminUsersPanel: React.FC = () => {
  const { data: users = [], isLoading, error: fetchError } = useUsers()
  const { data: allRoles = [], error: rolesError } = useRoles()
  const { data: permissions = [], error: permissionsError } = usePermissions()
  const createUser = useCreateUser()
  const updateUser = useUpdateUser()
  const deleteUser = useDeleteUser()

  const [search, setSearch] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const [editTarget, setEditTarget] = useState<User | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm())
  const people = usePersonOptions()
  const [mutationError, setMutationError] = useState<string | null>(null)

  const filtered = users.filter((u) => {
    const q = search.toLowerCase()
    return (
      u.username.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q)
    )
  })

  const roles = allRoles.filter((role) => getRoleVariant(role.name) !== null)

  const openCreate = () => {
    setForm(emptyForm())
    setMutationError(null)
    setShowCreate(true)
  }

  const openEdit = (user: User) => {
    setForm({
      username: user.username,
      email: user.email,
      password: '',
      active: user.active,
      personId: user.person_id ?? null,
      roleIds: user.roles.map((role) => role.id),
      permissionIds: user.permissions.map((permission) => permission.id),
    })
    setMutationError(null)
    setEditTarget(user)
  }

  const openDelete = (user: User) => {
    setMutationError(null)
    setDeleteTarget(user)
  }

  const closeAll = () => {
    setShowCreate(false)
    setEditTarget(null)
    setDeleteTarget(null)
    setMutationError(null)
  }

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    setMutationError(null)
    try {
      await createUser.mutateAsync({
        username: form.username,
        email: form.email,
        password: form.password,
        active: form.active,
        person_id: form.personId,
        role_ids: form.roleIds,
        permission_ids: form.permissionIds,
      })
      closeAll()
    } catch (err: unknown) {
      setMutationError(parseError(err))
    }
  }

  const handleEdit = async (e: FormEvent) => {
    e.preventDefault()
    if (!editTarget) return
    setMutationError(null)
    try {
      await updateUser.mutateAsync({
        id: editTarget.id,
        payload: {
          username: form.username,
          email: form.email,
          password: form.password || undefined,
          active: form.active,
          person_id: form.personId,
          role_ids: form.roleIds,
          permission_ids: form.permissionIds,
        },
      })
      closeAll()
    } catch (err: unknown) {
      setMutationError(parseError(err))
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setMutationError(null)
    try {
      await deleteUser.mutateAsync(deleteTarget.id)
      closeAll()
    } catch (err: unknown) {
      setMutationError(parseError(err))
    }
  }

  const isMutating =
    createUser.isPending || updateUser.isPending || deleteUser.isPending

  return (
    <>
      <Panel
        title="Usuarios"
        subtitle="Gestiona las cuentas de acceso a la plataforma."
        className="module-panel--full"
        actions={
          <button className="primary" type="button" onClick={openCreate}>
            + Crear usuario
          </button>
        }
      >
        <div style={{ marginBottom: 14 }}>
          <input
            className="input"
            type="search"
            aria-label="Buscar usuario"
            placeholder="Buscar por usuario o correo…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ maxWidth: 340 }}
          />
        </div>

        {fetchError && (
          <div className="notice notice--error">Error al cargar usuarios</div>
        )}

        {rolesError && (
          <div className="notice notice--error">Error al cargar roles</div>
        )}

        {permissionsError && (
          <div className="notice notice--error">Error al cargar permisos</div>
        )}

        <GenericTable<User>
          className="admin-users-table"
          loading={isLoading}
          emptyMessage="No hay usuarios registrados."
          rows={filtered}
          columns={[
            { key: 'username', label: 'Usuario' },
            { key: 'email', label: 'Correo' },
            {
              key: 'roles',
              label: 'Accesos',
              render: (value) => {
                const userRoles = Array.isArray(value) ? value as Role[] : []
                if (userRoles.length === 0) return 'Sin accesos'
                const seen = new Set<string>()
                return (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {userRoles
                      .filter((role) => {
                        const variant = getRoleVariant(role.name)
                        if (!variant || seen.has(variant)) return false
                        seen.add(variant)
                        return true
                      })
                      .map((role) => (
                        <span key={role.id} className="module-chip">
                          {roleLabel(role.name)}
                        </span>
                      ))}
                  </div>
                )
              },
            },
            {
              key: 'active',
              label: 'Activo',
              render: (val) => (
                <span
                  className={`module-chip status-chip ${val ? 'status-chip--on' : 'status-chip--off'}`}
                >
                  {val ? 'Activo' : 'Inactivo'}
                </span>
              ),
            },
            {
              key: 'id',
              label: 'Acciones',
              render: (_, row) => (
                <div className="row-actions row-actions--compact">
                  <button
                    className="action-button action-button--sm"
                    type="button"
                    onClick={() => openEdit(row)}
                    disabled={isMutating}
                  >
                    Editar
                  </button>
                  <button
                    className="action-button action-button--sm danger"
                    type="button"
                    onClick={() => openDelete(row)}
                    disabled={isMutating}
                  >
                    Eliminar
                  </button>
                </div>
              ),
            },
          ]}
        />
      </Panel>

      <InvitationsPanel roles={roles} permissions={permissions} />

      <MusicRolesPermissions roles={roles} permissions={permissions} />

      {showCreate && (
        <UserModal
          title="Crear usuario"
          form={form}
          roles={roles}
          permissions={permissions}
          people={people}
          setForm={setForm}
          error={mutationError}
          loading={createUser.isPending}
          isEdit={false}
          onSubmit={handleCreate}
          onClose={closeAll}
        />
      )}

      {editTarget && (
        <UserModal
          title={`Editar: ${editTarget.username}`}
          form={form}
          roles={roles}
          permissions={permissions}
          people={people}
          setForm={setForm}
          error={mutationError}
          loading={updateUser.isPending}
          isEdit={true}
          onSubmit={handleEdit}
          onClose={closeAll}
        />
      )}

      {deleteTarget && (
        <DeleteConfirm
          user={deleteTarget}
          loading={deleteUser.isPending}
          error={mutationError}
          onConfirm={handleDelete}
          onCancel={closeAll}
        />
      )}
    </>
  )
}

export default AdminUsersPanel

// ── Helpers ────────────────────────────────────────────────────────────────────

function parseError(err: unknown): string {
  if (err instanceof Error) {
    try {
      const parsed = JSON.parse(err.message)
      if (parsed?.detail) return parsed.detail
    } catch {
      // No es JSON: se usa el mensaje tal cual.
    }
    return err.message
  }
  return 'Error desconocido'
}

