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

// Qué significa cada estado/etiqueta (resumen de la hoja "Notas" del repertorio). Se muestra como ayuda.
export const SONG_STATUS_DESCRIPTIONS: Record<SongStatus, string> = {
  activa: 'Repertorio oficial, lista para usarse con regularidad en los servicios.',
  en_implementacion: 'En preparación: se está ensayando o adaptando antes de usarse.',
  legado: 'Ya no se usa con frecuencia; se conserva para ocasiones especiales, medleys o transiciones.',
  archivada: 'Retirada del repertorio; se guarda como parte del historial del ministerio.',
  en_pausa: 'Fuera de uso temporalmente por una decisión puntual.',
}

export const SONG_TAG_DESCRIPTIONS: Record<SongTag, string> = {
  navidad: 'Para la temporada de Navidad.',
  resurreccion: 'Para Semana Santa y Resurrección.',
  follow_me: 'Parte del repertorio Follow Me.',
}

export const isSongStatus =(value: unknown): value is SongStatus =>
  typeof value === 'string' && (SONG_STATUSES as readonly string[]).includes(value)

export const isSongTag = (value: unknown): value is SongTag =>
  typeof value === 'string' && (SONG_TAGS as readonly string[]).includes(value)

export const songTagsOf = (tags: unknown): SongTag[] => (Array.isArray(tags) ? tags.filter(isSongTag) : [])
