// Estado (uno por canción) y etiquetas (varias) del repertorio.
// Deben coincidir con SongStatus y SongTag en backend/app/modules/music/router.py.
export const SONG_STATUSES = ['activa', 'en_implementacion', 'legado', 'archivada', 'en_pausa'] as const
export type SongStatus = (typeof SONG_STATUSES)[number]

export const SONG_TAGS = ['navidad', 'resurreccion', 'follow_me'] as const
export type SongTag = (typeof SONG_TAGS)[number]

export const SONG_STATUS_LABELS: Record<SongStatus, string> = {
  activa: 'Activa',
  en_implementacion: 'En implementación',
  legado: 'Legado',
  archivada: 'Archivada / Retro',
  en_pausa: 'En pausa',
}

export const SONG_TAG_LABELS: Record<SongTag, string> = {
  navidad: 'Navidad',
  resurreccion: 'Resurrección',
  follow_me: 'Follow Me',
}

export const isSongStatus = (value: unknown): value is SongStatus =>
  typeof value === 'string' && (SONG_STATUSES as readonly string[]).includes(value)

export const isSongTag = (value: unknown): value is SongTag =>
  typeof value === 'string' && (SONG_TAGS as readonly string[]).includes(value)

export const songTagsOf = (tags: unknown): SongTag[] => (Array.isArray(tags) ? tags.filter(isSongTag) : [])
