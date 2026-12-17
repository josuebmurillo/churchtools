// Etiquetas de estado de las canciones del repertorio.
// Deben coincidir con SongStatus en backend/app/modules/music/router.py.
export const SONG_STATUSES = [
  'activa',
  'en_implementacion',
  'legado',
  'archivada',
  'en_pausa',
  'navidad',
  'resurreccion',
  'follow_me',
] as const

export type SongStatus = (typeof SONG_STATUSES)[number]

export const SONG_STATUS_LABELS: Record<SongStatus, string> = {
  activa: 'Activa',
  en_implementacion: 'En implementación',
  legado: 'Legado',
  archivada: 'Archivada / Retro',
  en_pausa: 'En pausa',
  navidad: 'Navidad',
  resurreccion: 'Resurrección',
  follow_me: 'Follow Me',
}

export const isSongStatus = (value: unknown): value is SongStatus =>
  typeof value === 'string' && (SONG_STATUSES as readonly string[]).includes(value)
