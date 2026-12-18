import type { Event, Facility, Ministry, Reservation } from '../types'

export type CalendarItem = {
  id: string
  type: 'event' | 'reservation' | 'combined'
  eventId?: number
  reservationId?: number
  title: string
  lines: string[]
}

/** Día local en formato YYYY-MM-DD (la clave que usan los calendarios). */
export const toLocalDateKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

/** "2026-12-20T10:00:00" o "2026-12-20" → "2026-12-20". */
export const dateKeyOf = (value?: string | null): string => (value ? value.split('T')[0] : '')

const parseLocalDate = (key: string): Date | null => {
  const [year, month, day] = key.split('-').map(Number)
  if (!year || !month || !day) return null
  return new Date(year, month - 1, day)
}

/** "dom 20 dic" para una clave YYYY-MM-DD. */
export const formatShortDate = (key: string): string => {
  const date = parseLocalDate(key)
  if (!date) return 'Sin fecha'
  return date
    .toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })
    .replace(/\./g, '')
}

/** "Hoy", "Mañana", "En 5 días", "Hace 3 días" o null si está lejos. */
export const relativeDayLabel = (key: string, todayKey: string): string | null => {
  const date = parseLocalDate(key)
  const today = parseLocalDate(todayKey)
  if (!date || !today) return null
  const days = Math.round((date.getTime() - today.getTime()) / 86_400_000)
  if (days === 0) return 'Hoy'
  if (days === 1) return 'Mañana'
  if (days === -1) return 'Ayer'
  if (days > 1 && days <= 14) return `En ${days} días`
  if (days < -1 && days >= -14) return `Hace ${-days} días`
  return null
}

export const buildCalendarDays = (calendarMonth: Date): Array<Date | null> => {
  const year = calendarMonth.getFullYear()
  const month = calendarMonth.getMonth()
  const start = new Date(year, month, 1)
  const end = new Date(year, month + 1, 0)
  const startWeekday = start.getDay()
  const totalDays = end.getDate()
  const weeks = Math.ceil((startWeekday + totalDays) / 7)
  const days: Array<Date | null> = []

  for (let week = 0; week < weeks; week += 1) {
    for (let day = 0; day < 7; day += 1) {
      const dayNumber = week * 7 + day - startWeekday + 1
      if (dayNumber < 1 || dayNumber > totalDays) {
        days.push(null)
      } else {
        days.push(new Date(year, month, dayNumber))
      }
    }
  }

  return days
}

const formatTime = (value?: string | null) => {
  if (!value) return ''
  const timePart = value.includes('T') ? value.split('T')[1] : value
  return timePart.slice(0, 5)
}

const formatTimeRange = (inicio?: string | null, fin?: string | null) => {
  const start = formatTime(inicio)
  const end = formatTime(fin)
  if (start && end) return `${start} - ${end}`
  return start || end || ''
}

export const buildCalendarItemsByDate = (
  events: Event[],
  reservations: Reservation[],
  facilitiesById: Map<number, Facility>,
  eventsById: Map<number, Event>,
  ministriesById: Map<number, Ministry>
) => {
  const map = new Map<string, CalendarItem[]>()

  const addItem = (date: string, item: CalendarItem) => {
    if (!map.has(date)) {
      map.set(date, [])
    }
    map.get(date)?.push(item)
  }

  const eventIdsWithReservation = new Set<number>()

  reservations.forEach((reservation) => {
    if (!reservation.inicio) return
    const dateKey = reservation.inicio.split('T')[0]
    const event = reservation.event_id ? eventsById.get(reservation.event_id) : undefined
    if (reservation.event_id) {
      eventIdsWithReservation.add(reservation.event_id)
    }
    const ministryName = event?.ministry_id
      ? ministriesById.get(event.ministry_id)?.name ?? 'Sin ministerio'
      : 'Sin ministerio'
    const facilityName = facilitiesById.get(reservation.facility_id)?.name ?? 'Sin lugar'
    const timeLabel = formatTimeRange(reservation.inicio, reservation.fin)
    const title = event?.name ?? facilityName
    const lines = [`Ministerio: ${ministryName}`, `Lugar: ${facilityName}`]
    if (reservation.estado) lines.push(`Estado: ${reservation.estado}`)
    if (timeLabel) lines.push(`Horario: ${timeLabel}`)

    addItem(dateKey, {
      id: reservation.event_id ? `combined-${reservation.id}` : `reservation-${reservation.id}`,
      type: reservation.event_id ? 'combined' : 'reservation',
      eventId: reservation.event_id ?? undefined,
      reservationId: reservation.id,
      title,
      lines,
    })
  })

  events.forEach((event) => {
    if (!event.date) return
    if (eventIdsWithReservation.has(event.id)) return
    const ministryName = event.ministry_id
      ? ministriesById.get(event.ministry_id)?.name ?? 'Sin ministerio'
      : 'Sin ministerio'
    const timeLabel = event.schedule ?? ''
    const lines = [`Ministerio: ${ministryName}`, 'Lugar: Sin lugar']
    if (timeLabel) lines.push(`Horario: ${timeLabel}`)
    // event.date puede traer hora ("2026-12-20T10:00:00"); el calendario agrupa por día.
    addItem(dateKeyOf(event.date), {
      id: `event-${event.id}`,
      type: 'event',
      eventId: event.id,
      title: event.name,
      lines,
    })
  })

  return map
}

/**
 * Horario que cubre el cronograma de un evento ("HH:MM-HH:MM | tipo | ..." por línea):
 * desde el primer inicio hasta el último fin. Sirve de horario por defecto de la reserva.
 */
export const timelineSpanOf = (serialized: string): { start: string; end: string } | null => {
  const isTime = (value: string) => /^\d{2}:\d{2}$/.test(value)
  let start = ''
  let end = ''
  serialized
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      const [timePart = ''] = line.split('|')
      const [from = '', to = ''] = timePart.split('-').map((item) => item.trim())
      if (isTime(from) && (!start || from < start)) start = from
      if (isTime(to) && (!end || to > end)) end = to
    })
  return start && end && start < end ? { start, end } : null
}

/** "2026-12-20T09:30:00" → "09:30" */
export const timeOf = (value?: string | null) => (value ? value.split('T')[1]?.slice(0, 5) ?? '' : '')

/**
 * Busca otra reserva del mismo espacio que se cruce con el horario dado.
 * Devuelve la reserva en conflicto o undefined.
 */
export const findReservationConflict = (
  reservations: Reservation[],
  facilityId: number,
  date: string,
  start: string,
  end: string,
  excludeReservationId?: number
) => {
  if (!facilityId || !date || !start || !end) return undefined
  const from = `${date}T${start}`
  const to = `${date}T${end}`
  return reservations.find((reservation) => {
    if (reservation.facility_id !== facilityId) return false
    if (excludeReservationId && reservation.id === excludeReservationId) return false
    if (!reservation.inicio || !reservation.fin) return false
    const otherFrom = reservation.inicio.slice(0, 16)
    const otherTo = reservation.fin.slice(0, 16)
    return otherFrom < to && otherTo > from
  })
}
