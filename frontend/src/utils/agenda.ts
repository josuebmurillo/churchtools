import type { AgendaEvent } from '../services/agenda'

/**
 * Separa lo que le toca a la persona (su equipo, su ministerio, una invitación o un turno) de los
 * eventos abiertos a toda la iglesia. Conserva el orden de fechas en cada grupo.
 */
export const splitAgenda = <T extends Pick<AgendaEvent, 'audience' | 'shifts'>>(events: T[]) => {
  const isMine = (event: T) => event.audience !== 'general' || Boolean(event.shifts?.length)
  return { mine: events.filter(isMine), general: events.filter((event) => !isMine(event)) }
}
