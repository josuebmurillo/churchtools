// Disponibilidad de los músicos y rol mensual de bandas: tipos y cálculos que no dependen de la pantalla.

export type BandAssignment = {
  /** Vacío si es un invitado: alguien sin ficha en la app (ver guest_name). */
  person_id: number | null
  guest_name?: string | null
  guest?: boolean
  name: string
  instrument: string
  /** Marcó el día como no disponible (después de armarse el rol, o antes si se acordó). */
  unavailable?: boolean
  /** Toca aunque marcó el día como no disponible: quien arma el rol lo habló con la persona. */
  agreed?: boolean
}

export type BandEvent = {
  event_id: number
  name: string
  date: string
  saved: boolean
  /** Cuántas personas lleva cada puesto en este culto. */
  positions?: BandPosition[]
  assignments: BandAssignment[]
  missing: Array<{ instrument: string; count: number }>
}

export type BandPosition = { instrument: string; count: number }

export type BandSchedule = {
  month: string
  positions: BandPosition[]
  events: BandEvent[]
  load?: Array<{ person_id: number; name: string; count: number }>
}

export type Musician = {
  id: number
  person_id: number
  name: string
  instruments: string[]
  active: boolean
}

export type UnavailableDay = { person_id: number; name: string; date: string; note?: string | null }

/** "2026-12" del día dado (hora local). */
export const monthKeyOf = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`

/** Mes anterior o siguiente: shiftMonth('2026-12', 1) → '2027-01'. */
export const shiftMonth = (month: string, delta: number): string => {
  const [year, number] = month.split('-').map(Number)
  return monthKeyOf(new Date(year, number - 1 + delta, 1))
}

const MONTH_FORMAT = new Intl.DateTimeFormat('es', { month: 'long', year: 'numeric' })

/** "diciembre de 2026" → "Diciembre 2026". */
export const monthLabel = (month: string): string => {
  const [year, number] = month.split('-').map(Number)
  const text = MONTH_FORMAT.format(new Date(year, number - 1, 1)).replace(' de ', ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

/**
 * Semanas del mes, de lunes a domingo. Cada día es su fecha "AAAA-MM-DD"; los huecos antes del 1 y
 * después del último día son null.
 */
export const monthWeeks = (month: string): Array<Array<string | null>> => {
  const [year, number] = month.split('-').map(Number)
  const daysInMonth = new Date(year, number, 0).getDate()
  const offset = (new Date(year, number - 1, 1).getDay() + 6) % 7 // lunes = 0
  const cells: Array<string | null> = Array.from({ length: offset }, () => null)
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(`${month}-${String(day).padStart(2, '0')}`)
  }
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks: Array<Array<string | null>> = []
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7))
  return weeks
}

/** Quiénes pueden tocar un instrumento en un culto: lo tocan, están activos, libres ese día y sin otro puesto. */
export const eligibleMusicians = (
  musicians: Musician[],
  instrument: string,
  day: string,
  unavailable: UnavailableDay[],
  takenPersonIds: Set<number>
): Musician[] => {
  const off = new Set(unavailable.filter((item) => item.date === day).map((item) => item.person_id))
  return musicians
    .filter(
      (musician) =>
        musician.active &&
        musician.instruments.includes(instrument) &&
        !off.has(musician.person_id) &&
        !takenPersonIds.has(musician.person_id)
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
}

/**
 * Quienes tocan el instrumento pero marcaron el día como no disponible (y no tienen otro puesto):
 * se pueden poner igual si quien arma el rol lo acordó con la persona.
 */
export const unavailableMusiciansFor = (
  musicians: Musician[],
  instrument: string,
  day: string,
  unavailable: UnavailableDay[],
  takenPersonIds: Set<number>
): Musician[] => {
  const off = new Set(unavailable.filter((item) => item.date === day).map((item) => item.person_id))
  return musicians
    .filter(
      (musician) =>
        musician.active &&
        musician.instruments.includes(instrument) &&
        off.has(musician.person_id) &&
        !takenPersonIds.has(musician.person_id)
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
}

/** Disponibilidad del equipo para un culto: quiénes pueden ese día y quiénes no. */
export const availabilityForDay = (musicians: Musician[], day: string, unavailable: UnavailableDay[]) => {
  const off = new Set(unavailable.filter((item) => item.date === day).map((item) => item.person_id))
  const active = musicians.filter((musician) => musician.active).sort((a, b) => a.name.localeCompare(b.name, 'es'))
  return {
    available: active.filter((musician) => !off.has(musician.person_id)),
    unavailable: active.filter((musician) => off.has(musician.person_id)),
  }
}

/** Puestos del culto en orden, con quién va en cada uno (o null si está vacío). */
export const slotsOf = (
  positions: BandPosition[],
  assignments: BandAssignment[]
): Array<{ instrument: string; index: number; assignment: BandAssignment | null }> => {
  const byInstrument = new Map<string, BandAssignment[]>()
  assignments.forEach((item) => {
    byInstrument.set(item.instrument, [...(byInstrument.get(item.instrument) ?? []), item])
  })
  return positions.flatMap((position) =>
    Array.from({ length: position.count }, (_, index) => ({
      instrument: position.instrument,
      index,
      assignment: byInstrument.get(position.instrument)?.[index] ?? null,
    }))
  )
}

/** Cuántas veces toca cada persona en el rol: para repartir parejo y verlo de un vistazo. */
export const loadOf = (events: BandEvent[]): Map<number, number> => {
  const load = new Map<number, number>()
  events.forEach((event) =>
    event.assignments.forEach((item) => {
      if (item.person_id !== null) load.set(item.person_id, (load.get(item.person_id) ?? 0) + 1)
    })
  )
  return load
}

/** Puestos del culto: los suyos, o los de siempre si no tiene. */
export const positionsOf = (event: BandEvent, fallback: BandPosition[]): BandPosition[] =>
  event.positions ?? fallback

/** Cambia en `delta` la cantidad de personas de un puesto (entre 0 y 12). */
export const resizePosition = (positions: BandPosition[], instrument: string, delta: number): BandPosition[] =>
  positions.map((position) =>
    position.instrument === instrument
      ? { ...position, count: Math.min(12, Math.max(0, position.count + delta)) }
      : position
  )

/** Lo que falta cubrir según los puestos del culto. */
export const missingOf = (positions: BandPosition[], assignments: BandAssignment[]) =>
  positions
    .map((position) => ({
      instrument: position.instrument,
      count: position.count - assignments.filter((item) => item.instrument === position.instrument).length,
    }))
    .filter((item) => item.count > 0)
