import { describe, expect, it } from 'vitest'
import { findSameNamePeople, normalizeName, sortPeopleByName } from './teamMembers'

const people = [
  { id: 1, name: 'José Pérez' },
  { id: 2, name: 'Ana Mora' },
  { id: 3, name: 'Álvaro Rojas' },
]

describe('integrantes de equipo', () => {
  it('compara nombres sin acentos, mayúsculas ni espacios de más', () => {
    expect(normalizeName('  JOSÉ   pérez ')).toBe('jose perez')
  })

  it('avisa si ya hay alguien con el mismo nombre', () => {
    expect(findSameNamePeople(people, 'jose perez').map((p) => p.id)).toEqual([1])
    expect(findSameNamePeople(people, 'José')).toEqual([])
    expect(findSameNamePeople(people, 'Jo')).toEqual([])
  })

  it('ordena por nombre en español', () => {
    expect(sortPeopleByName(people).map((p) => p.id)).toEqual([3, 2, 1])
  })
})
