// Funciones de la app de Voluntarios fuera de la agenda: equipos que lidera la persona, sus eventos y
// comunicados, los roles de sus integrantes, y pedir una consejería.
import { buildUrl, fetchJson } from './api'

export type MyTeam = {
  team_id: number
  team_name: string
  ministry_id: number | null
  ministry_name: string | null
  role: string | null
  leads: boolean
}

export type MyTeams = { linked: boolean; person_id: number | null; teams: MyTeam[]; leads_any: boolean }

export type TeamEvent = {
  id: number
  name: string
  date: string
  note: string | null
  team_id: number
  team_name: string
  counts: { invitados: number; confirmado: number; tal_vez: number; no_asiste: number }
}

export type MyAnnouncement = {
  id: number
  title: string
  content: string
  audience: string
  team_id: number | null
  team_name: string | null
  published_at: string | null
  can_delete: boolean
}

export type TeamRoster = {
  team_id: number
  team_name: string
  roles: { id: number; name: string }[]
  members: { member_id: number; person_id: number; name: string; role_id: number | null; role: string | null }[]
}

export type CounselingRequest = {
  id: number
  fecha: string
  motivo: string
  estado: string
  consejero: string | null
}

const send = <T,>(url: string, method: 'POST' | 'PUT' | 'DELETE', payload?: unknown) =>
  fetchJson<T>(url, {
    method,
    headers: payload !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: payload !== undefined ? JSON.stringify(payload) : undefined,
  })

const events = (path: string) => buildUrl('events', `/my-agenda${path}`)

export const fetchMyTeams = () => fetchJson<MyTeams>(events('/teams'))
export const fetchTeamEvents = () => fetchJson<TeamEvent[]>(events('/team-events'))
export const createTeamEvent = (payload: { team_id: number; name: string; date: string; time?: string; note?: string }) =>
  send<TeamEvent>(events('/team-events'), 'POST', payload)
export const deleteTeamEvent = (id: number) => send(events(`/team-events/${id}`), 'DELETE')
export const fetchTeamRoster = (teamId: number) => fetchJson<TeamRoster>(events(`/teams/${teamId}/members`))
export const setMemberRole = (teamId: number, memberId: number, roleId: number | null) =>
  send<TeamRoster>(events(`/teams/${teamId}/members/${memberId}`), 'PUT', { role_id: roleId })

export const fetchMyAnnouncements = () => fetchJson<MyAnnouncement[]>(buildUrl('comms', '/my-announcements'))
export const createTeamAnnouncement = (payload: { team_id: number; title: string; content: string }) =>
  send<MyAnnouncement>(buildUrl('comms', '/my-teams/announcements'), 'POST', payload)
export const deleteTeamAnnouncement = (id: number) => send(buildUrl('comms', `/my-teams/announcements/${id}`), 'DELETE')

export const fetchMyCounseling = () => fetchJson<CounselingRequest[]>(buildUrl('consejeria', '/my-requests'))
export const requestCounseling = (payload: { motivo: string; preferencia?: string }) =>
  send<CounselingRequest>(buildUrl('consejeria', '/my-requests'), 'POST', payload)
