/** Estado civil como se muestra; en la base hay valores escritos de varias formas. */
const MARITAL_LABELS: Record<string, string> = {
  soltero: 'Soltero/a',
  soltera: 'Soltero/a',
  casado: 'Casado/a',
  casada: 'Casado/a',
  union_libre: 'Unión libre',
  'union libre': 'Unión libre',
  divorciado: 'Divorciado/a',
  divorciada: 'Divorciado/a',
  viudo: 'Viudo/a',
  viuda: 'Viudo/a',
  separado: 'Separado/a',
  separada: 'Separado/a',
}

export const maritalLabel = (value: string | null | undefined): string => {
  const v = (value ?? '').trim()
  if (!v) return 'No especificado'
  return MARITAL_LABELS[v.toLowerCase()] ?? v.charAt(0).toUpperCase() + v.slice(1).replace(/_/g, ' ')
}
