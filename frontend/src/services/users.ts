import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { buildUrl, fetchJson, type AuthPermission } from './api'

export type Role = {
  id: number
  name: string
  description?: string | null
}

export type User = {
  id: number
  person_id?: number | null
  username: string
  email: string
  active: boolean
  roles: Role[]
  permissions: AuthPermission[]
}

export type Permission = AuthPermission

export type UserCreatePayload = {
  username: string
  email: string
  password: string
  person_id?: number | null
  active: boolean
  role_ids: number[]
  permission_ids: number[]
}

export type UserUpdatePayload = {
  username: string
  email: string
  password?: string
  person_id?: number | null
  active: boolean
  role_ids: number[]
  permission_ids: number[]
}

const USERS_KEY = ['users']
const ROLES_KEY = ['roles']
const PERMISSIONS_KEY = ['permissions']

const rolePermissionsKey = (roleId: number | null) => ['role-permissions', roleId]

export function useUsers() {
  return useQuery<User[]>({
    queryKey: USERS_KEY,
    queryFn: () => fetchJson<User[]>(buildUrl('security', '/users')),
    staleTime: 30_000,
  })
}

export function useRoles() {
  return useQuery<Role[]>({
    queryKey: ROLES_KEY,
    queryFn: () => fetchJson<Role[]>(buildUrl('security', '/roles')),
    staleTime: 30_000,
  })
}

export function usePermissions() {
  return useQuery<Permission[]>({
    queryKey: PERMISSIONS_KEY,
    queryFn: () => fetchJson<Permission[]>(buildUrl('security', '/permissions')),
    staleTime: 30_000,
  })
}

export function useRolePermissions(roleId: number | null) {
  return useQuery<Permission[]>({
    queryKey: rolePermissionsKey(roleId),
    enabled: roleId !== null,
    queryFn: () => fetchJson<Permission[]>(buildUrl('security', `/roles/${roleId}/permissions`)),
    staleTime: 30_000,
  })
}

export function useCreateUser() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: UserCreatePayload) =>
      fetchJson<User>(buildUrl('security', '/users'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: USERS_KEY }),
  })
}

export function useUpdateUser() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: UserUpdatePayload }) =>
      fetchJson<User>(buildUrl('security', `/users/${id}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: USERS_KEY }),
  })
}

export function useDeleteUser() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: number) =>
      fetchJson<{ deleted: boolean; id: number }>(buildUrl('security', `/users/${id}`), {
        method: 'DELETE',
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: USERS_KEY }),
  })
}

// ── Invitaciones ───────────────────────────────────────────────────────────────

export type InvitationStatus = 'pendiente' | 'usada' | 'vencida' | 'revocada'

export type Invitation = {
  id: number
  email: string | null
  roles: Array<{ id: number; name: string }>
  permissions: Array<{ id: number; name: string }>
  created_at: string
  expires_at: string
  used_at: string | null
  used_by: string | null
  status: InvitationStatus
}

/** Al crearla, el código se devuelve una sola vez. */
export type CreatedInvitation = Invitation & { code: string }

export type InvitationCreatePayload = {
  email: string | null
  role_ids: number[]
  permission_ids: number[]
  expires_in_days: number
}

const INVITATIONS_KEY = ['invitations']

export function useInvitations() {
  return useQuery<Invitation[]>({
    queryKey: INVITATIONS_KEY,
    queryFn: () => fetchJson<Invitation[]>(buildUrl('security', '/invitations')),
    staleTime: 15_000,
  })
}

export function useCreateInvitation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: InvitationCreatePayload) =>
      fetchJson<CreatedInvitation>(buildUrl('security', '/invitations'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: INVITATIONS_KEY }),
  })
}

export function useRevokeInvitation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: number) =>
      fetchJson<{ revoked: boolean; id: number }>(buildUrl('security', `/invitations/${id}`), {
        method: 'DELETE',
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: INVITATIONS_KEY }),
  })
}

export function useAddRolePermission() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ roleId, permissionId }: { roleId: number; permissionId: number }) =>
      fetchJson<{ added: boolean; role_id: number; permission_id: number }>(
        buildUrl('security', `/roles/${roleId}/permissions/${permissionId}`),
        { method: 'POST' }
      ),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: rolePermissionsKey(variables.roleId) })
      queryClient.invalidateQueries({ queryKey: USERS_KEY })
    },
  })
}

export function useRemoveRolePermission() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ roleId, permissionId }: { roleId: number; permissionId: number }) =>
      fetchJson<{ deleted: boolean; role_id: number; permission_id: number }>(
        buildUrl('security', `/roles/${roleId}/permissions/${permissionId}`),
        { method: 'DELETE' }
      ),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: rolePermissionsKey(variables.roleId) })
      queryClient.invalidateQueries({ queryKey: USERS_KEY })
    },
  })
}
