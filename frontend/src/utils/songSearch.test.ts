import { describe, expect, it } from 'vitest'
import type { Song } from '../types'
import { songSearchRank } from './songSearch'

const song = (name: string, extra: Partial<Song> = {}): Song => ({ id: 1, name, ...extra })

describe('songSearchRank', () => {
  it('pone primero el título que empieza igual y al final la categoría', () => {
    const songs = [
      song('Gracia', { category: 'Alabanza' }),
      song('Quien te alaba'),
      song('Alaba'),
    ]
    const order = songs
      .map((item) => ({ name: item.name, rank: songSearchRank(item, 'alaba') as number }))
      .sort((a, b) => a.rank - b.rank)
      .map((item) => item.name)
    expect(order).toEqual(['Alaba', 'Quien te alaba', 'Gracia'])
  })

  it('ignora tildes, mayúsculas y el orden de las palabras', () => {
    expect(songSearchRank(song('Canción de Resurrección'), 'RESURRECCION cancion')).not.toBeNull()
    expect(songSearchRank(song('Gracia'), 'santo')).toBeNull()
  })
})
