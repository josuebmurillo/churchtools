import { describe, expect, it } from 'vitest'
import {
  currentSectionIndex,
  describeGuideAnalysis,
  describeUploadSteps,
  estimateUploadSecondsLeft,
  formatMegabytes,
  formatSecondsLeft,
  formatSectionTime,
  isGuideAnalysisPending,
  sectionName,
  uploadOverallPercent,
  validateMultitrackZip,
  type MultitrackUploadState,
} from './multitracks'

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

describe('carga de un ZIP de multipistas', () => {
  const MB = 1024 * 1024
  const base: MultitrackUploadState = { phase: 'uploading', fileName: 'pistas.zip', loaded: 0, total: 400 * MB, startedAt: 0 }

  it('muestra tamaños legibles', () => {
    expect(formatMegabytes(5.25 * MB)).toBe('5,3 MB')
    expect(formatMegabytes(234 * MB)).toBe('234 MB')
    expect(formatMegabytes(1.5 * 1024 * MB)).toBe('1,5 GB')
  })

  it('estima lo que falta de subir con la velocidad real', () => {
    expect(estimateUploadSecondsLeft(100 * MB, 400 * MB, 10_000)).toBe(30)
    expect(estimateUploadSecondsLeft(0, 400 * MB, 10_000)).toBeNull()
    expect(estimateUploadSecondsLeft(1 * MB, 400 * MB, 500)).toBeNull() // muy pronto para estimar
    expect(formatSecondsLeft(5)).toBe('quedan unos segundos')
    expect(formatSecondsLeft(42)).toBe('quedan ~45 s')
    expect(formatSecondsLeft(150)).toBe('quedan ~3 min')
  })

  it('la barra avanza al subir y al preparar las pistas', () => {
    expect(uploadOverallPercent({ ...base, loaded: 200 * MB })).toBe(35)
    const server = { song_id: 1, status: 'converting', done: 0, total: 9, total_stems: 8 }
    expect(uploadOverallPercent({ ...base, phase: 'processing', server })).toBe(70)
    expect(Math.round(uploadOverallPercent({ ...base, phase: 'processing', server: { ...server, done: 9 } }))).toBe(98)
    expect(uploadOverallPercent({ ...base, phase: 'done' })).toBe(100)
  })

  it('explica cada paso con el avance', () => {
    const uploading = describeUploadSteps({ ...base, loaded: 100 * MB }, 10_000)
    expect(uploading.map((step) => step.state)).toEqual(['active', 'pending'])
    expect(uploading[0].detail).toBe('100 MB de 400 MB · quedan ~30 s')

    const server = { song_id: 1, status: 'converting', done: 3, total: 9, total_stems: 8 }
    const preparing = describeUploadSteps({ ...base, phase: 'processing', server }, 20_000)
    expect(preparing.map((step) => step.state)).toEqual(['done', 'active'])
    expect(preparing[1].detail).toBe('3 de 9')

    const failed = describeUploadSteps({ ...base, phase: 'failed', server, error: 'El ZIP solo trae la guía' }, 0)
    expect(failed[1]).toMatchObject({ state: 'error', detail: 'El ZIP solo trae la guía' })

    const cut = describeUploadSteps({ ...base, phase: 'failed', error: 'Se cortó la conexión' }, 0)
    expect(cut.map((step) => step.state)).toEqual(['error', 'pending'])
  })

  it('revisa el archivo antes de subirlo', () => {
    expect(validateMultitrackZip({ name: 'pistas.zip', size: 10 * MB })).toBeNull()
    expect(validateMultitrackZip({ name: 'pistas.rar', size: 10 * MB })).toMatch(/\.zip/)
    expect(validateMultitrackZip({ name: 'pistas.zip', size: 3 * 1024 * MB })).toMatch(/2 GB/)
  })
})
