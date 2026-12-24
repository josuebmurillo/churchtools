/** Texto para comparar: sin mayúsculas, tildes ni espacios sobrantes. */
export const normalizeText = (value: string | number | null | undefined): string =>
  String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** ¿Está cada palabra buscada en alguna parte del texto? El orden no importa. */
export const matchesWords = (text: string, query: string): boolean => {
  const target = normalizeText(text)
  return normalizeText(query)
    .split(' ')
    .every((word) => target.includes(word))
}
