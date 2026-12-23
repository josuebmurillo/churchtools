import type { MultitrackAnalysisStatus } from '../types'

/** Estados en los que el análisis todavía puede cambiar y conviene volver a preguntar. */
export const isGuideAnalysisPending = (status?: MultitrackAnalysisStatus | null): boolean =>
  status?.status === 'queued' || status?.status === 'running'

/**
 * Texto para el músico sobre la detección automática de secciones (Intro, Verso, Coro…).
 * Devuelve null cuando no hay nada que decir.
 */
export const describeGuideAnalysis = (status?: MultitrackAnalysisStatus | null): string | null => {
  if (!status) return null
  switch (status.status) {
    case 'queued':
      return 'Las secciones de la canción se detectarán en unos minutos.'
    case 'running':
      return 'Buscando las secciones de la canción…'
    case 'done':
      return status.sections_found > 0
        ? status.sections_found === 1
          ? 'Se detectó 1 sección.'
          : `Se detectaron ${status.sections_found} secciones.`
        : 'No se detectaron secciones en la pista guía.'
    case 'failed':
      return 'No se pudieron detectar las secciones. Puedes ensayar igual con la barra de tiempo.'
    case 'unavailable':
      return 'La detección automática de secciones no está activada. Puedes ensayar igual con la barra de tiempo.'
    case 'not_applicable':
      return 'El ZIP no trae pista guía, así que no hay marcas de secciones.'
    default:
      return status.detail ?? null
  }
}

// Códigos que guarda el análisis de la guía (ver backend section_detector.py) → nombre para el músico.
const SECTION_NAMES: Record<string, string> = {
  i: 'Intro',
  v: 'Verso',
  pc: 'Pre-coro',
  c: 'Coro',
  rf: 'Refrain',
  it: 'Interludio',
  in: 'Instrumental',
  p: 'Puente',
  o: 'Final',
}

export const sectionName = (code: string): string => {
  const raw = code.trim()
  if (!raw) return 'Sección'
  const verse = /^v(\d+)$/i.exec(raw)
  if (verse) return `Verso ${verse[1]}`
  return SECTION_NAMES[raw.toLowerCase()] ?? raw
}

// "m:ss" para mostrar dónde empieza una sección.
export const formatSectionTime = (seconds: number): string => {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`
}

// Índice de la sección que está sonando (la última que ya empezó), o -1 antes de la primera.
export const currentSectionIndex = (starts: number[], position: number): number => {
  let current = -1
  starts.forEach((start, index) => {
    if (position + 0.05 >= start) current = index
  })
  return current
}
