// Mi agenda (cada persona) e invitados de un evento (administración).
import { buildUrl, fetchJson } from './api'

export type RsvpStatus = 'confirmado' | 'tal_vez' | 'no_asiste'
export type EventAudience = 'general' | 'ministry' | 'team'

export const RSVP_LABELS: Record<RsvpStatus, string> = {
  confirmado: 'Asistiré',
  tal_vez: 'Tal vez',
  no_asiste: 'No podré',
}

/** Cómo se lee la respuesta en la lista del admin. */
export const RSVP_ADMIN_LABELS: Record<RsvpStatus | 'sin_respuesta', string> = {
  confirmado: 'Confirmado',
  tal_vez: 'Tal vez',
  no_asiste: 'No asiste',
  sin_respuesta: 'Sin respuesta',
}

export const AUDIENCE_LABELS: Record<EventAudience, string> = {
  general: 'Toda la iglesia',
  ministry: 'Un ministerio',
  team: 'Un equipo',
}

export type AgendaSchedule = { inicio?: string | null; fin?: string | null; tipo?: string | null; observacion?: string | null }

/** Turno de servicio de la persona en el evento (rol, horario y estado). */
export type AgendaShift = { role: string; inicio?: string | null; fin?: string | null; estado?: string | null }

export type AgendaEvent = {
  id: number
  name: string
  date: string
  audience: EventAudience
  audience_label: string
  reasons: string[]
  is_worship: boolean
  schedules: AgendaSchedule[]
  shifts?: AgendaShift[]
  rsvp: RsvpStatus | null
  rsvp_note: string | null
}

export type MyAgenda = {
  linked: boolean
  person: { id: number; name: string | null } | null
  upcoming: AgendaEvent[]
  past: AgendaEvent[]
}

export type Invitee = {
  person_id: number
  name: string
  reasons: string[]
  individual: boolean
  only_individual: boolean
  rsvp: RsvpStatus | null
  rsvp_note: string | null
  responded_at: string | null
}

export type InviteeList = {
  event_id: number
  audience: EventAudience
  audience_label: string
  total: number
  counts: Record<RsvpStatus | 'sin_respuesta', number>
  invitees: Invitee[]
}

export const fetchMyAgenda = () => fetchJson<MyAgenda>(buildUrl('events', '/my-agenda'))

export const saveMyRsvp = (eventId: number, status: RsvpStatus, note?: string) =>
  fetchJson<{ event_id: number; status: RsvpStatus; note: string | null }>(
    buildUrl('events', `/my-agenda/${eventId}/rsvp`),
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, note: note?.trim() || null }),
    }
  )

export const fetchInvitees = (eventId: number) => fetchJson<InviteeList>(buildUrl('events', `/event-invitees/${eventId}`))

export const addGuest = (eventId: number, personId: number) =>
  fetchJson<InviteeList>(buildUrl('events', `/event-invitees/${eventId}/guests`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ person_id: personId }),
  })

export const removeGuest = (eventId: number, personId: number) =>
  fetchJson<InviteeList>(buildUrl('events', `/event-invitees/${eventId}/guests/${personId}`), { method: 'DELETE' })
