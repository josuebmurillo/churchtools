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
