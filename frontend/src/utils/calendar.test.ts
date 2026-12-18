import { describe, expect, it } from 'vitest'
import type { Reservation } from '../types'
import {
  dateKeyOf,
  findReservationConflict,
  formatShortDate,
  relativeDayLabel,
  timelineSpanOf,
  timeOf,
  toLocalDateKey,
} from './calendar'

describe('fechas locales', () => {
  it('toLocalDateKey usa el día local, no UTC (a las 21:00 en Costa Rica ya es mañana en UTC)', () => {
    expect(toLocalDateKey(new Date(2026, 11, 20, 21, 30))).toBe('2026-12-20')
    expect(toLocalDateKey(new Date(2026, 0, 5, 0, 5))).toBe('2026-01-05')
  })

  it('dateKeyOf y timeOf separan fecha y hora', () => {
    expect(dateKeyOf('2026-12-20T09:30:00')).toBe('2026-12-20')
    expect(dateKeyOf(null)).toBe('')
    expect(timeOf('2026-12-20T09:30:00')).toBe('09:30')
    expect(timeOf('2026-12-20')).toBe('')
    expect(timeOf(undefined)).toBe('')
  })

  it('formatShortDate muestra día, número y mes en español', () => {
    expect(formatShortDate('2026-12-20')).toMatch(/dom.*20.*dic/)
    expect(formatShortDate('no-es-fecha')).toBe('Sin fecha')
  })

  it('relativeDayLabel dice Hoy, Mañana, Ayer o la distancia corta', () => {
    const today = '2026-12-17'
    expect(relativeDayLabel('2026-12-17', today)).toBe('Hoy')
    expect(relativeDayLabel('2026-12-18', today)).toBe('Mañana')
    expect(relativeDayLabel('2026-12-16', today)).toBe('Ayer')
    expect(relativeDayLabel('2026-12-22', today)).toBe('En 5 días')
    expect(relativeDayLabel('2026-12-14', today)).toBe('Hace 3 días')
    expect(relativeDayLabel('2027-02-01', today)).toBeNull()
  })
})

describe('horario del cronograma', () => {
  it('va del primer inicio al último fin, sin importar el orden de los bloques', () => {
    const serialized = [
      '10:15-11:00 | Predica |  | ',
      '09:30-09:45 | Bienvenida |  | 4',
      '09:45-10:15 | Alabanza y Adoración |  | ',
    ].join('\n')
    expect(timelineSpanOf(serialized)).toEqual({ start: '09:30', end: '11:00' })
  })

  it('ignora bloques sin hora y devuelve null si no hay horario válido', () => {
    expect(timelineSpanOf('--:----:-- | general |  | ')).toBeNull()
    expect(timelineSpanOf('')).toBeNull()
    expect(timelineSpanOf('11:00-10:00 | x |  | ')).toBeNull()
  })
})

describe('choque de reservas', () => {
  const reservations: Reservation[] = [
    { id: 1, facility_id: 7, event_id: 3, inicio: '2026-12-20T09:30:00', fin: '2026-12-20T12:00:00' } as Reservation,
    { id: 2, facility_id: 8, event_id: 4, inicio: '2026-12-20T09:00:00', fin: '2026-12-20T10:00:00' } as Reservation,
  ]

  it('detecta el cruce en el mismo espacio', () => {
    expect(findReservationConflict(reservations, 7, '2026-12-20', '11:00', '13:00')?.id).toBe(1)
  })

  it('no cuenta otro espacio, horarios contiguos ni la misma reserva', () => {
    expect(findReservationConflict(reservations, 9, '2026-12-20', '09:00', '10:00')).toBeUndefined()
    expect(findReservationConflict(reservations, 7, '2026-12-20', '12:00', '13:00')).toBeUndefined()
    expect(findReservationConflict(reservations, 7, '2026-12-20', '08:00', '09:30')).toBeUndefined()
    expect(findReservationConflict(reservations, 7, '2026-12-20', '10:00', '11:00', 1)).toBeUndefined()
  })

  it('sin datos completos no hay conflicto', () => {
    expect(findReservationConflict(reservations, 7, '', '10:00', '11:00')).toBeUndefined()
    expect(findReservationConflict(reservations, 7, '2026-12-20', '', '11:00')).toBeUndefined()
  })
})
