import { describe, expect, it } from 'vitest'
import { busyPeopleFor, coverageOf, defaultShiftTimes, shiftsOverlap } from './shifts'

const shift = (id: number, start: string, end: string) => ({
  id,
  event_id: 1,
  role_id: id,
  inicio: `2099-05-10T${start}`,
  fin: `2099-05-10T${end}`,
})

describe('turnos de voluntarios', () => {
  it('detecta cruces de horario; tocarse en el borde no cuenta', () => {
    expect(shiftsOverlap(shift(1, '09:00', '11:00'), shift(2, '10:00', '12:00'))).toBe(true)
    expect(shiftsOverlap(shift(1, '09:00', '11:00'), shift(2, '11:00', '12:00'))).toBe(false)
    expect(shiftsOverlap({ ...shift(1, '09:00', '11:00'), fin: null }, shift(2, '10:00', '12:00'))).toBe(false)
  })

  it('sugiere dos horas desde la hora del evento', () => {
    expect(defaultShiftTimes('2099-05-10T10:30:00')).toEqual({ start: '10:30', end: '12:30' })
    expect(defaultShiftTimes('2099-05-10T22:15:00')).toEqual({ start: '22:15', end: '23:59' })
    expect(defaultShiftTimes('2099-05-10')).toEqual({ start: '09:00', end: '11:00' })
  })

  it('resume la cobertura sin contar cancelados', () => {
    const shifts = [shift(1, '09:00', '11:00'), shift(2, '09:00', '11:00'), shift(3, '12:00', '13:00')]
    const assignments = [
      { id: 1, shift_id: 1, person_id: 10, estado: 'confirmado' },
      { id: 2, shift_id: 2, person_id: 11, estado: 'pendiente' },
      { id: 3, shift_id: 3, person_id: 10, estado: 'cancelado' },
    ]
    expect(coverageOf(shifts, assignments)).toEqual({ shifts: 3, people: 2, pending: 1, uncovered: 1 })
  })

  it('marca ocupada a quien ya sirve a esa hora', () => {
    const morning = shift(1, '09:00', '11:00')
    const overlapping = shift(2, '10:00', '12:00')
    const busy = busyPeopleFor(overlapping, [morning, overlapping], [
      { id: 1, shift_id: 1, person_id: 10, estado: 'confirmado' },
      { id: 2, shift_id: 1, person_id: 11, estado: 'cancelado' },
    ])
    expect(busy.get(10)?.id).toBe(1)
    expect(busy.has(11)).toBe(false)
  })
})
