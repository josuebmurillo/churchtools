import type { Event, EventSchedule, Repertoire, RepertoireSong, Song } from '../types'
import { dateKeyOf } from './calendar'

/** Un bloque de Alabanza y Adoración con su evento y su setlist. */
export type RehearsalCard = {
  schedule: EventSchedule
  event: Event | undefined
  repertoire: Repertoire | undefined
  songsCount: number
  eventName: string
  date: string
  startTime: string
  endTime: string
}

export type SetlistEditorItem = {
  id: number
  songId: number
  order: number
  name: string
  key: string | number
  bpm: string | number
  pdf: string
  mediaUrl: string
  lyrics: string
}

/** Día del culto: la fecha del evento o, si no tiene, la del cronograma. */
export const eventDateKey = (item: { date: string; schedule: EventSchedule }) =>
  dateKeyOf(item.date) || dateKeyOf(item.schedule.inicio)

export type RecentRepertoire = {
  id: number
  eventId: number
  eventName: string
  date: string
  songs: { id: number; name: string }[]
}

/** Los `limit` repertorios con canciones anteriores a `beforeKey`, del más reciente al más antiguo. */
export const recentRepertoiresBefore = (
  cards: RehearsalCard[],
  repertoireSongs: RepertoireSong[],
  songsById: Map<number, Song>,
  beforeKey: string,
  exceptEventId: number | undefined,
  limit = 4
): RecentRepertoire[] => {
  const seen = new Set<number>()
  return [...cards]
    .reverse()
    .flatMap((item) => {
      const date = eventDateKey(item)
      const repertoire = item.repertoire
      if (!repertoire || item.schedule.event_id === exceptEventId || !date) return []
      if (date >= beforeKey || seen.has(repertoire.id)) return []
      seen.add(repertoire.id)
      const songs = repertoireSongs
        .filter((song) => song.repertoire_id === repertoire.id)
        .sort((a, b) => (a.orden ?? 999) - (b.orden ?? 999))
        .map((song) => ({ id: song.song_id, name: songsById.get(song.song_id)?.name ?? `Canción #${song.song_id}` }))
      return songs.length ? [{ id: repertoire.id, eventId: repertoire.event_id, eventName: item.eventName, date, songs }] : []
    })
    .slice(0, limit)
}

export type SongRecency = { times: number; lastDate: string; lastEvent: string }

/** Por canción: en cuántos de esos repertorios salió y cuándo fue la última vez. */
export const songRecencyOf = (repertoires: RecentRepertoire[]) => {
  const map = new Map<number, SongRecency>()
  repertoires.forEach((repertoire) => {
    repertoire.songs.forEach((song) => {
      const current = map.get(song.id)
      // Van del más reciente al más antiguo: la primera vez que aparece es la última que se cantó.
      if (current) current.times += 1
      else map.set(song.id, { times: 1, lastDate: repertoire.date, lastEvent: repertoire.eventName })
    })
  })
  return map
}
