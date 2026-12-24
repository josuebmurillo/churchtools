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

// ---------------------------------------------------------------------------
// Subida de un ZIP de multipistas: 1) el navegador sube el archivo, 2) el servidor prepara las pistas.
// ---------------------------------------------------------------------------

export const MAX_MULTITRACK_ZIP_BYTES = 2 * 1024 * 1024 * 1024 // igual que nginx (client_max_body_size 2G)

export type MultitrackServerUploadStatus = {
  song_id: number
  status: string // idle | queued | extracting | converting | finishing | done | failed
  done: number
  total: number
  total_stems: number
  detail?: string | null
  updated_at?: string
}

export type MultitrackUploadState = {
  phase: 'uploading' | 'processing' | 'done' | 'failed'
  fileName: string
  loaded: number
  total: number
  startedAt: number
  server?: MultitrackServerUploadStatus
  error?: string
}

// Parte de la barra que corresponde a subir el archivo; el resto es preparar las pistas.
const UPLOAD_SHARE = 70

export const isServerUploadActive = (status?: string | null) =>
  status === 'queued' || status === 'extracting' || status === 'converting' || status === 'finishing'

export const formatMegabytes = (bytes: number): string => {
  const megabytes = Math.max(0, bytes) / (1024 * 1024)
  if (megabytes >= 1024) return `${(megabytes / 1024).toFixed(1).replace('.', ',')} GB`
  return `${megabytes < 10 ? megabytes.toFixed(1).replace('.', ',') : Math.round(megabytes)} MB`
}

/** Segundos que faltan para terminar de subir, o null mientras no hay datos suficientes para estimar. */
export const estimateUploadSecondsLeft = (loaded: number, total: number, elapsedMs: number): number | null => {
  if (total <= 0 || loaded <= 0 || loaded >= total || elapsedMs < 1500) return null
  const bytesPerMs = loaded / elapsedMs
  return Math.ceil((total - loaded) / bytesPerMs / 1000)
}

export const formatSecondsLeft = (seconds: number): string => {
  if (seconds < 10) return 'quedan unos segundos'
  if (seconds < 60) return `quedan ~${Math.ceil(seconds / 5) * 5} s`
  const minutes = Math.round(seconds / 60)
  return minutes === 1 ? 'queda ~1 min' : `quedan ~${minutes} min`
}

export const uploadOverallPercent = (state: MultitrackUploadState): number => {
  if (state.phase === 'done') return 100
  if (state.phase === 'uploading') {
    return state.total > 0 ? Math.min(UPLOAD_SHARE, (state.loaded / state.total) * UPLOAD_SHARE) : 0
  }
  const server = state.server
  if (!server || server.total <= 0) return UPLOAD_SHARE
  if (server.status === 'finishing') return 98
  return UPLOAD_SHARE + (Math.min(server.done, server.total) / server.total) * (98 - UPLOAD_SHARE)
}

export type UploadStep = { label: string; detail: string; state: 'pending' | 'active' | 'done' | 'error' }

/** Los dos pasos que ve el músico, con el detalle del que está en curso. */
export const describeUploadSteps = (state: MultitrackUploadState, now: number): UploadStep[] => {
  const uploading = state.phase === 'uploading'
  const failedWhileUploading = state.phase === 'failed' && !state.server
  let uploadDetail = `${formatMegabytes(state.total)}`
  if (uploading) {
    const seconds = estimateUploadSecondsLeft(state.loaded, state.total, now - state.startedAt)
    uploadDetail = `${formatMegabytes(state.loaded)} de ${formatMegabytes(state.total)}`
    if (seconds !== null) uploadDetail += ` · ${formatSecondsLeft(seconds)}`
  }

  const server = state.server
  let prepareDetail = ''
  if (state.phase === 'done') {
    const stems = server?.total_stems ?? 0
    prepareDetail = `${stems} ${stems === 1 ? 'pista lista' : 'pistas listas'}`
  } else if (state.phase === 'failed' && server) {
    prepareDetail = state.error ?? 'No se pudieron preparar las pistas.'
  } else if (server?.status === 'queued') {
    prepareDetail = 'En cola…'
  } else if (server?.status === 'extracting') {
    prepareDetail = 'Descomprimiendo el ZIP…'
  } else if (server?.status === 'converting') {
    prepareDetail = `${server.done} de ${server.total}`
  } else if (server?.status === 'finishing') {
    prepareDetail = 'Guardando…'
  }

  return [
    {
      label: 'Subir el archivo',
      detail: failedWhileUploading ? (state.error ?? 'No se pudo subir el archivo.') : uploadDetail,
      state: failedWhileUploading ? 'error' : uploading ? 'active' : 'done',
    },
    {
      label: 'Preparar las pistas',
      detail: prepareDetail,
      state:
        state.phase === 'done'
          ? 'done'
          : state.phase === 'failed' && server
            ? 'error'
            : state.phase === 'processing'
              ? 'active'
              : 'pending',
    },
  ]
}

/** Revisión antes de subir, para no esperar una subida que el servidor va a rechazar. */
export const validateMultitrackZip = (file: Pick<File, 'name' | 'size'>): string | null => {
  if (!file.name.toLowerCase().endsWith('.zip')) return 'El archivo tiene que ser un .zip con las pistas.'
  if (file.size === 0) return 'El archivo está vacío.'
  if (file.size > MAX_MULTITRACK_ZIP_BYTES) {
    return `El ZIP pesa ${formatMegabytes(file.size)}; el máximo es 2 GB. Prueba con las pistas en MP3.`
  }
  return null
}

export const parseStructureTimeToSeconds = (timeValue: string) => {
  const value = timeValue.trim()
  const match = value.match(/^(\d+):(\d{2}\.\d{3})$/)
  if (!match) return Number.NaN
  const minutes = Number(match[1])
  const seconds = Number(match[2])
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds)) return Number.NaN
  return (minutes * 60) + seconds
}

export const getSectionMarkerLabel = (section: string) => {
  const raw = section.trim()
  if (!raw) return '?'

  const knownCodes: Record<string, string> = {
    i: 'I',
    v: 'V',
    c: 'C',
    p: 'P',
    pc: 'PC',
    rf: 'RF',
    it: 'It',
    in: 'In',
    o: 'O',
  }

  const normalized = raw.toLowerCase()
  if (knownCodes[normalized]) {
    return knownCodes[normalized]
  }

  if (/^v\d+$/i.test(raw)) {
    return `V${raw.slice(1)}`
  }

  const words = raw
    .split(/\s+/)
    .filter(Boolean)

  if (words.length === 0) return '?'
  if (words.length === 1) return words[0].slice(0, 1).toUpperCase()
  return words.map((word) => word.slice(0, 1).toUpperCase()).join('')
}
