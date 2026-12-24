import type { Song } from '../types'
import { SONG_STATUS_LABELS, SONG_TAG_LABELS, isSongStatus, songTagsOf } from './songStatus'
import { matchesWords, normalizeText } from './text'

/**
 * Qué tan bien coincide una canción: 0 es lo mejor (el título empieza igual), null es que no coincide.
 * Sin este orden, buscar «Alaba» mostraba antes todas las canciones de la categoría «Alabanza».
 */
export const songSearchRank = (song: Song, query: string): number | null => {
  const wanted = normalizeText(query)
  if (!wanted) return 0
  const title = normalizeText(song.name)
  if (title.startsWith(wanted)) return 0
  if (title.split(/[^a-z0-9]+/).some((word) => word.startsWith(wanted))) return 1
  if (matchesWords(title, wanted)) return 2
  if (matchesWords([song.author, song.version_artist].filter(Boolean).join(' '), wanted)) return 3
  const rest = [
    song.name,
    song.author,
    song.version_artist,
    song.key,
    song.category,
    song.genre,
    song.service_section,
    isSongStatus(song.status) ? SONG_STATUS_LABELS[song.status] : '',
    ...songTagsOf(song.tags).map((tag) => SONG_TAG_LABELS[tag]),
  ]
  return matchesWords(rest.filter(Boolean).join(' '), wanted) ? 4 : null
}
