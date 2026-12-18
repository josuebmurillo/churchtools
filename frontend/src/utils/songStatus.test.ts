import { describe, expect, it } from 'vitest'
import {
  SONG_STATUSES,
  SONG_STATUS_DESCRIPTIONS,
  SONG_STATUS_LABELS,
  SONG_TAGS,
  SONG_TAG_LABELS,
  isSongStatus,
  isSongTag,
  songTagsOf,
} from './songStatus'

describe('estados y etiquetas de canciones', () => {
  it('cada estado y etiqueta tiene nombre visible (y los estados, explicación)', () => {
    SONG_STATUSES.forEach((status) => {
      expect(SONG_STATUS_LABELS[status]).toBeTruthy()
      expect(SONG_STATUS_DESCRIPTIONS[status]).toBeTruthy()
    })
    SONG_TAGS.forEach((tag) => expect(SONG_TAG_LABELS[tag]).toBeTruthy())
  })

  it('incluye los estados y etiquetas pedidos (incluido Follow Me)', () => {
    expect([...SONG_STATUSES]).toEqual(['activa', 'en_implementacion', 'legado', 'archivada', 'en_pausa'])
    expect([...SONG_TAGS]).toEqual(['navidad', 'resurreccion', 'follow_me'])
  })

  it('reconoce solo valores válidos', () => {
    expect(isSongStatus('activa')).toBe(true)
    expect(isSongStatus('Activa')).toBe(false)
    expect(isSongStatus(null)).toBe(false)
    expect(isSongTag('follow_me')).toBe(true)
    expect(isSongTag('pascua')).toBe(false)
  })

  it('songTagsOf descarta lo que no es etiqueta', () => {
    expect(songTagsOf(['navidad', 'otra', 3, 'follow_me'])).toEqual(['navidad', 'follow_me'])
    expect(songTagsOf('navidad')).toEqual([])
    expect(songTagsOf(undefined)).toEqual([])
  })
})
