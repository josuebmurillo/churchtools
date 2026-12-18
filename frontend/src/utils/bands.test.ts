import { describe, expect, it } from 'vitest'
import {
  availabilityForDay,
  eligibleMusicians,
  loadOf,
  missingOf,
  positionsOf,
  resizePosition,
  monthLabel,
  monthWeeks,
  shiftMonth,
  slotsOf,
  unavailableMusiciansFor,
  type Musician,
} from './bands'

const musician = (person_id: number, name: string, instruments: string[], active = true): Musician => ({
  id: person_id,
  person_id,
  name,
  instruments,
  active,
})

describe('meses', () => {
  it('avanza y retrocede cruzando el año', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2027-01', -1)).toBe('2026-12')
  })

  it('nombra el mes en español', () => {
    expect(monthLabel('2026-12')).toBe('Diciembre 2026')
  })

  it('arma semanas de lunes a domingo', () => {
    // Diciembre de 2026 empieza en martes y tiene 31 días.
    const weeks = monthWeeks('2026-12')
    expect(weeks[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    expect(weeks.every((week) => week.length === 7)).toBe(true)
    expect(weeks.flat().filter(Boolean)).toHaveLength(31)
  })
})

describe('rol de bandas', () => {
  const team = [
    musician(1, 'Ana', ['Voz principal', 'Teclado']),
    musician(2, 'Beto', ['Voz principal']),
    musician(3, 'Caro', ['Voz principal'], false),
  ]

  it('solo ofrece a quien toca el instrumento, está activo, libre y sin otro puesto', () => {
    const unavailable = [{ person_id: 2, name: 'Beto', date: '2026-12-06' }]
    expect(eligibleMusicians(team, 'Voz principal', '2026-12-06', unavailable, new Set()).map((m) => m.name)).toEqual([
      'Ana',
    ])
    expect(eligibleMusicians(team, 'Voz principal', '2026-12-13', unavailable, new Set([1])).map((m) => m.name)).toEqual([
      'Beto',
    ])
  })

  it('reparte los puestos y cuenta cuántas veces toca cada quien', () => {
    const positions = [
      { instrument: 'Voz principal', count: 1 },
      { instrument: 'Coros', count: 2 },
    ]
    const slots = slotsOf(positions, [{ person_id: 2, name: 'Beto', instrument: 'Coros' }])
    expect(slots.map((slot) => [slot.instrument, slot.assignment?.name ?? null])).toEqual([
      ['Voz principal', null],
      ['Coros', 'Beto'],
      ['Coros', null],
    ])
    const events = [
      { event_id: 1, name: 'Culto', date: '', saved: true, missing: [], assignments: [{ person_id: 2, name: 'Beto', instrument: 'Coros' }] },
      { event_id: 2, name: 'Culto', date: '', saved: true, missing: [], assignments: [{ person_id: 2, name: 'Beto', instrument: 'Coros' }] },
    ]
    expect(loadOf(events).get(2)).toBe(2)
  })
})

describe('disponibilidad por culto', () => {
  const team = [
    musician(1, 'Ana', ['Bajo']),
    musician(2, 'Beto', ['Bajo', 'Coros']),
    musician(3, 'Caro', ['Coros'], false),
  ]
  const off = [{ person_id: 2, name: 'Beto', date: '2026-12-20' }]

  it('separa disponibles y no disponibles, sin los inactivos', () => {
    const day = availabilityForDay(team, '2026-12-20', off)
    expect(day.available.map((m) => m.name)).toEqual(['Ana'])
    expect(day.unavailable.map((m) => m.name)).toEqual(['Beto'])
  })

  it('ofrece a los no disponibles aparte, para cuando se acordó', () => {
    expect(unavailableMusiciansFor(team, 'Bajo', '2026-12-20', off, new Set()).map((m) => m.name)).toEqual(['Beto'])
    expect(unavailableMusiciansFor(team, 'Bajo', '2026-12-20', off, new Set([2]))).toEqual([])
    expect(unavailableMusiciansFor(team, 'Bajo', '2026-12-27', off, new Set())).toEqual([])
  })
})

describe('puestos por culto', () => {
  const defaults = [
    { instrument: 'Dirección', count: 1 },
    { instrument: 'Coros', count: 2 },
  ]

  it('usa los puestos del culto o los de siempre', () => {
    const event = { event_id: 1, name: 'Culto', date: '', saved: false, assignments: [], missing: [] }
    expect(positionsOf(event, defaults)).toBe(defaults)
    const own = [{ instrument: 'Coros', count: 4 }]
    expect(positionsOf({ ...event, positions: own }, defaults)).toBe(own)
  })

  it('suma y quita lugares entre 0 y 12', () => {
    expect(resizePosition(defaults, 'Coros', 1)[1].count).toBe(3)
    expect(resizePosition(defaults, 'Dirección', -5)[0].count).toBe(0)
    expect(resizePosition([{ instrument: 'Coros', count: 12 }], 'Coros', 1)[0].count).toBe(12)
  })

  it('cuenta lo que falta, con invitados incluidos', () => {
    const assignments = [{ person_id: null, guest: true, name: 'Visita', instrument: 'Coros' }]
    expect(missingOf(defaults, assignments)).toEqual([
      { instrument: 'Dirección', count: 1 },
      { instrument: 'Coros', count: 1 },
    ])
  })

  it('los invitados no suman carga', () => {
    const events = [
      {
        event_id: 1,
        name: 'Culto',
        date: '',
        saved: true,
        missing: [],
        assignments: [{ person_id: null, guest: true, name: 'Visita', instrument: 'Coros' }],
      },
    ]
    expect(loadOf(events).size).toBe(0)
  })
})
