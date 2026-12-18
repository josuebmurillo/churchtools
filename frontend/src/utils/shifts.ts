// Lógica de los turnos de voluntarios (sin React, para probarla aparte).
import type { Shift, ShiftAssignment } from '../types'

export type AssignmentState = 'pendiente' | 'confirmado' | 'cancelado'

export const ASSIGNMENT_STATES: AssignmentState[] = ['pendiente', 'confirmado', 'cancelado']

export const ASSIGNMENT_LABELS: Record<AssignmentState, string> = {
  pendiente: 'Por confirmar',
  confirmado: 'Confirmado',
  cancelado: 'Cancelado',
}

export const stateOf = (assignment: ShiftAssignment): AssignmentState =>
  ASSIGNMENT_STATES.includes(assignment.estado as AssignmentState)
    ? (assignment.estado as AssignmentState)
    : 'pendiente'

/** Igual que el backend: comparten algún momento. Sin horario completo no se sabe. */
export const shiftsOverlap = (a: Shift, b: Shift): boolean =>
  Boolean(a.inicio && a.fin && b.inicio && b.fin && a.inicio < b.fin && b.inicio < a.fin)

/** Horario sugerido para un turno nuevo: desde la hora del evento, dos horas. */
export const defaultShiftTimes = (eventDate?: string | null): { start: string; end: string } => {
  const time = eventDate?.split('T')[1]?.slice(0, 5)
  if (!time || !/^\d{2}:\d{2}$/.test(time)) return { start: '09:00', end: '11:00' }
  const [hours, minutes] = time.split(':').map(Number)
  if (hours + 2 > 23) return { start: time, end: '23:59' }
  return { start: time, end: `${String(hours + 2).padStart(2, '0')}:${String(minutes).padStart(2, '0')}` }
}

export type EventCoverage = {
  shifts: number
  people: number
  pending: number
  /** Turnos sin nadie activo (todas sus asignaciones canceladas o ninguna). */
  uncovered: number
}

export const coverageOf = (shifts: Shift[], assignments: ShiftAssignment[]): EventCoverage => {
  const active = assignments.filter((item) => stateOf(item) !== 'cancelado')
  const activeByShift = new Set(active.map((item) => item.shift_id))
  return {
    shifts: shifts.length,
    people: new Set(active.map((item) => item.person_id)).size,
    pending: active.filter((item) => stateOf(item) === 'pendiente').length,
    uncovered: shifts.filter((shift) => !activeByShift.has(shift.id)).length,
  }
}

/**
 * Para cada persona, el turno que le impediría tomar `target` (se cruza en horario y no está
 * cancelado). Sirve para mostrarla como ocupada antes de que el backend lo rechace.
 */
export const busyPeopleFor = (
  target: Shift,
  shifts: Shift[],
  assignments: ShiftAssignment[],
): Map<number, Shift> => {
  const byId = new Map(shifts.map((shift) => [shift.id, shift]))
  const busy = new Map<number, Shift>()
  for (const assignment of assignments) {
    if (assignment.shift_id === target.id || stateOf(assignment) === 'cancelado') continue
    const other = byId.get(assignment.shift_id)
    if (other && shiftsOverlap(target, other)) busy.set(assignment.person_id, other)
  }
  return busy
}
