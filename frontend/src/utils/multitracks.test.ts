import { describe, expect, it } from 'vitest'
import { describeGuideAnalysis, isGuideAnalysisPending } from './multitracks'

const status = (value: string, sections = 0) => ({
  song_id: 1,
  status: value,
  sections_found: sections,
  attempts: 0,
  updated_at: '2026-12-23T00:00:00',
})

describe('análisis de la pista guía', () => {
  it('sigue preguntando solo mientras está en cola o en curso', () => {
    expect(isGuideAnalysisPending(status('queued'))).toBe(true)
    expect(isGuideAnalysisPending(status('running'))).toBe(true)
    expect(isGuideAnalysisPending(status('failed'))).toBe(false)
    expect(isGuideAnalysisPending(status('unavailable'))).toBe(false)
    expect(isGuideAnalysisPending(null)).toBe(false)
  })

  it('explica cada estado con palabras, sin códigos en inglés', () => {
    expect(describeGuideAnalysis(status('done', 1))).toBe('Se detectó 1 sección.')
    expect(describeGuideAnalysis(status('done', 5))).toBe('Se detectaron 5 secciones.')
    expect(describeGuideAnalysis(status('failed'))).toMatch(/Puedes ensayar igual/)
    expect(describeGuideAnalysis(status('unavailable'))).toMatch(/no está activada/)
    expect(describeGuideAnalysis(null)).toBeNull()
    for (const value of ['queued', 'running', 'done', 'failed', 'unavailable', 'not_applicable']) {
      expect(describeGuideAnalysis(status(value))).not.toMatch(/failed|queued|running|unavailable/)
    }
  })
})
