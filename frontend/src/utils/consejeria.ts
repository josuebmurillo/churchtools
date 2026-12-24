import { dateKeyOf } from './calendar'

const ESTADO_LABELS: Record<string, string> = {
  solicitada: 'Solicitada',
  abierta: 'Abierta',
  en_proceso: 'En proceso',
  cerrada: 'Cerrada',
}

/** "en_proceso" → "En proceso"; un estado desconocido se muestra tal cual. */
export const estadoLabel = (estado?: string | null): string => {
  if (!estado) return 'Sin estado'
  return ESTADO_LABELS[estado.toLowerCase()] ?? estado
}

/** "2026-11-17T06:00:00" → "17 nov 2026" (la fecha local, sin la hora). */
export const formatConsejeriaDate = (value?: string | null): string => {
  const key = dateKeyOf(value)
  const [year, month, day] = key.split('-').map(Number)
  if (!year || !month || !day) return 'Sin fecha'
  return new Date(year, month - 1, day)
    .toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
    .replace(/\./g, '')
}
