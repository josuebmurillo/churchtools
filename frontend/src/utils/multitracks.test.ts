import { describe, expect, it } from 'vitest'
import { currentSectionIndex, describeGuideAnalysis, formatSectionTime, isGuideAnalysisPending, sectionName } from './multitracks'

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

describe('secciones de la guía', () => {
  it('muestra el nombre de cada sección en vez del código', () => {
    expect(['I', 'V1', 'C', 'It', 'V2', 'RF', 'In', 'PC', 'P', 'O'].map(sectionName)).toEqual([
      'Intro', 'Verso 1', 'Coro', 'Interludio', 'Verso 2', 'Refrain', 'Instrumental', 'Pre-coro', 'Puente', 'Final',
    ])
    expect(sectionName('Tag')).toBe('Tag')
  })

  it('muestra el minuto sin milisegundos', () => {
    expect(formatSectionTime(11.99)).toBe('0:11')
    expect(formatSectionTime(206.93)).toBe('3:26')
  })

  it('sabe qué sección está sonando', () => {
    const starts = [12, 22, 42]
    expect(currentSectionIndex(starts, 5)).toBe(-1)
    expect(currentSectionIndex(starts, 12)).toBe(0)
    expect(currentSectionIndex(starts, 30)).toBe(1)
    expect(currentSectionIndex(starts, 200)).toBe(2)
  })
})
