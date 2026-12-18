import { describe, expect, it } from 'vitest'
import { estadoLabel, formatConsejeriaDate } from './consejeria'

describe('consejerías', () => {
  it('muestra el estado con palabras', () => {
    expect(estadoLabel('en_proceso')).toBe('En proceso')
    expect(estadoLabel('ABIERTA')).toBe('Abierta')
    expect(estadoLabel(null)).toBe('Sin estado')
    expect(estadoLabel('otro')).toBe('otro')
  })

  it('muestra la fecha sin la hora', () => {
    expect(formatConsejeriaDate('2026-11-17T06:00:00')).toMatch(/^17 nov 2026$/)
    expect(formatConsejeriaDate('')).toBe('Sin fecha')
  })
})
