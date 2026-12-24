import { describe, expect, it } from 'vitest'
import { splitAgenda } from './agenda'

describe('mi agenda', () => {
  it('pone aparte lo de sus equipos y ministerios, sin cambiar el orden', () => {
    const events = [
      { id: 1, audience: 'general' as const },
      { id: 2, audience: 'team' as const },
      { id: 3, audience: 'general' as const, shifts: [] },
      { id: 4, audience: 'ministry' as const },
    ]
    const { mine, general } = splitAgenda(events)
    expect(mine.map((event) => event.id)).toEqual([2, 4])
    expect(general.map((event) => event.id)).toEqual([1, 3])
  })

  it('un culto general en el que la persona sirve cuenta como suyo', () => {
    const { mine, general } = splitAgenda([{ audience: 'general' as const, shifts: [{ role: 'Sonido' }] }])
    expect(mine).toHaveLength(1)
    expect(general).toHaveLength(0)
  })
})
