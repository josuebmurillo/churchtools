import type { Person } from '../types'

/** "  José  Pérez " → "jose perez": para comparar nombres sin acentos, mayúsculas ni espacios extra. */
export const normalizeName = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/** Personas ya registradas con el mismo nombre, para no crear a alguien dos veces. */
export const findSameNamePeople = (people: Person[], name: string): Person[] => {
  const target = normalizeName(name)
  if (target.length < 3) return []
  return people.filter((person) => normalizeName(person.name) === target)
}

export const sortPeopleByName = (people: Person[]): Person[] =>
  [...people].sort((a, b) => a.name.localeCompare(b.name, 'es'))
