import { lazy, Suspense, useMemo, useState, type FormEvent } from 'react'
import ErrorBoundary from '../components/ErrorBoundary'
import AdminHeader from '../components/AdminHeader'
import AdminSidebar, { type AdminSection } from '../components/AdminSidebar'
import AnnouncementsPanel from '../components/AnnouncementsPanel'
import { matchesWords } from '../utils/text'
import AdminUsersPanel from '../components/AdminUsersPanel'
import VendorsPanel from '../components/VendorsPanel'
import VolunteerShiftsPanel from '../components/VolunteerShiftsPanel'
import CalendarPanel from '../components/CalendarPanel'
import ConsejeriaPanel from '../components/ConsejeriaPanel'
import DashboardSummary from '../components/DashboardSummary'
import MapPanel from '../components/MapPanel'
import MinistriesPanel from '../components/MinistriesPanel'
import MyAgenda from '../components/MyAgenda'
import Panel from '../components/Panel'
import { useSectionHash } from '../hooks/useSectionHash'
import { useApiData } from '../hooks/useApiData'
import { maritalLabel } from '../utils/people'
import { buildUrl, fetchJson, getAllowedSections, getAuthUser, postJson } from '../services/api'
import {
  buildCalendarDays,
  buildCalendarItemsByDate,
  findReservationConflict,
  timeOf,
  timelineSpanOf,
  toLocalDateKey,
} from '../utils/calendar'
import {
  buildAgePyramid,
  buildGenderDoughnut,
  buildMaritalDoughnut,
  buildAttendanceChart,
  defaultChartOptions,
} from '../utils/metrics'
import type {
  Consejeria,
  DiscipleshipCourse,
  Event,
  EventAudience,
  EventSchedule,
  AttendanceReport,
  AttendanceSnapshot,
  Facility,
  Ministry,
  ParticipationReport,
  Person,
  PersonDiscipleshipRecord,
  Reservation,
  RepertoireSong,
  Song,
  Team,
  TeamMember,
  TeamRole,
} from '../types'

// Los gráficos pesan más que el resto de la app: se descargan al abrir estas secciones.
const MetricsPanel = lazy(() => import('../components/MetricsPanel'))
const TrackingPanel = lazy(() => import('../components/TrackingPanel'))

type AdminAppProps = {
  onLogout: () => void
}

const MILLISECONDS_PER_YEAR = 31557600000

const normalizeGender = (value: string | null | undefined): 'Masculino' | 'Femenino' | 'Otros' => {
  const v = (value ?? '').trim().toLowerCase()
  if (['m', 'masculino', 'hombre', 'male'].includes(v)) return 'Masculino'
  if (['f', 'femenino', 'mujer', 'female'].includes(v)) return 'Femenino'
  return 'Otros'
}

const calculateAge = (birthDate: string | null | undefined, referenceNowMs: number) => {
  if (!birthDate) return null
  const birthMs = new Date(birthDate).getTime()
  if (Number.isNaN(birthMs)) return null
  return Math.floor((referenceNowMs - birthMs) / MILLISECONDS_PER_YEAR)
}

const normalizeTimelineType = (value: string | null | undefined) =>
  (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()

const isWorshipTimelineType = (value: string | null | undefined) => {
  const normalized = normalizeTimelineType(value)
  return normalized === 'alabanza y adoracion' || normalized === 'worship'
}

type MinistryDeletePreview = {
  ministry_id: number
  ministry_name: string
  teams: number
  team_roles: number
  team_members: number
  members_with_role_links: number
  child_ministries: number
  requires_cascade: boolean
}

type MinistryDeleteResult = {
  deleted: boolean
  id: number
  cascade: boolean
  summary?: {
    teams_deleted: number
    team_roles_deleted: number
    team_members_deleted: number
    members_unassigned: number
    child_ministries_detached: number
  }
}

const formatApiError = (err: unknown, fallback: string) => {
  if (!(err instanceof Error)) return fallback
  try {
    const payload = JSON.parse(err.message)
    if (typeof payload?.detail === 'string') return payload.detail
    if (typeof payload?.detail?.message === 'string') return payload.detail.message
  } catch {
    // ignore parse errors and fall back to raw message
  }
  return err.message || fallback
}

const AdminApp = ({ onLogout }: AdminAppProps) => {
  const [ageReferenceNowMs] = useState(() => Date.now())
  const currentUser = getAuthUser()
  const canEditPeople = Boolean(currentUser?.permissions.some((permission) => permission.name === 'admin:personas'))
  const moduleSections = getAllowedSections('admin', currentUser?.permissions ?? []) as AdminSection[]
  // "Mi agenda" no pide permiso: cada persona ve sus propias invitaciones.
  const allowedSections: AdminSection[] = [...moduleSections, 'agenda']
  const [activeSection, setActiveSection] = useSectionHash<AdminSection>(allowedSections, allowedSections[0] ?? 'resumen')
  // Cada sección pide solo lo que muestra; al volver a ella, sus datos se actualizan.
  const isOn = (...sections: AdminSection[]) => sections.includes(activeSection)
  const ministries = useApiData<Ministry[]>(buildUrl('ministries', '/ministries'), [], isOn('resumen', 'ministerios', 'seguimiento', 'comunicados', 'calendario', 'metricas', 'mapa'))
  const teams = useApiData<Team[]>(buildUrl('ministries', '/teams'), [], isOn('ministerios', 'seguimiento', 'comunicados', 'calendario', 'metricas', 'mapa'))
  const teamMembers = useApiData<TeamMember[]>(buildUrl('ministries', '/team-members'), [], isOn('ministerios', 'seguimiento', 'consejerias', 'calendario', 'metricas', 'mapa'))
  const teamRoles = useApiData<TeamRole[]>(buildUrl('ministries', '/team-roles'), [], isOn('ministerios', 'seguimiento', 'metricas', 'mapa'))
  const people = useApiData<Person[]>(buildUrl('people', '/people'), [], isOn('resumen', 'ministerios', 'seguimiento', 'consejerias', 'calendario', 'metricas', 'mapa'))
  const eventSchedules = useApiData<EventSchedule[]>(buildUrl('events', '/event-schedules'), [], isOn('calendario'))
  const musicRepertoires = useApiData<{ id: number; event_id: number }[]>(buildUrl('music', '/repertoires'), [], isOn('calendario'))
  const musicRepertoireSongs = useApiData<RepertoireSong[]>(buildUrl('music', '/repertoire-songs'), [], isOn('calendario'))
  const musicSongs = useApiData<Song[]>(buildUrl('music', '/songs'), [], isOn('calendario'))
  const consejerias = useApiData<Consejeria[]>(buildUrl('consejeria', '/consejerias'), [], isOn('consejerias'))
  const discipleshipCourses = useApiData<DiscipleshipCourse[]>(buildUrl('people', '/discipleship-courses'), [], isOn('seguimiento'))
  const discipleshipRecords = useApiData<PersonDiscipleshipRecord[]>(buildUrl('people', '/discipulado'), [], isOn('seguimiento'))
  const events = useApiData<Event[]>(buildUrl('events', '/events'), [], isOn('resumen', 'calendario', 'metricas'))
  const facilities = useApiData<Facility[]>(buildUrl('calendar', '/facilities'), [], isOn('resumen', 'calendario'))
  const reservations = useApiData<Reservation[]>(buildUrl('calendar', '/reservations'), [], isOn('resumen', 'calendario'))
  const participation = useApiData<ParticipationReport>(buildUrl('reports', '/reports/participation'), {
    total_activos: 0,
    total_voluntarios: 0,
  }, isOn('resumen'))
  const attendance = useApiData<AttendanceReport>(buildUrl('reports', '/reports/attendance'), {
    total_asistencia: 0,
    total_visitantes: 0,
    total_servidores: 0,
    event_id: null,
  }, isOn('metricas'))
  const attendanceHistory = useApiData<AttendanceSnapshot[]>(
    buildUrl('reports', '/reports/attendance/history'),
    [], isOn('metricas'))

  const [ministryForm, setMinistryForm] = useState({ name: '', description: '', parent_id: '' })
  const [teamForm, setTeamForm] = useState({ name: '', ministry_id: '', description: '' })
  const [ministryRoleForm, setMinistryRoleForm] = useState({ name: '', level: '', ministry_id: '' })
  const [actionStatus, setActionStatus] = useState<string | null>(null)
  const [calendarMonth, setCalendarMonth] = useState(() => new Date())
  const [calendarEventForm, setCalendarEventForm] = useState({
    id: '',
    name: '',
    date: '',
    ministry_id: '',
    schedule: '',
    is_worship: false,
    timeline_blocks: '',
    audience: 'general' as EventAudience,
    team_id: '',
  })
  const [calendarReservationForm, setCalendarReservationForm] = useState({
    id: '',
    facility_id: '',
    event_id: '',
    inicio: '',
    fin: '',
    responsable_person_id: '',
    estado: '',
  })
  const [reservationStartTime, setReservationStartTime] = useState('')
  const [reservationEndTime, setReservationEndTime] = useState('')
  const [responsableName, setResponsableName] = useState('')
  const [editingMinistryId, setEditingMinistryId] = useState<number | null>(null)
  // const [editingMinistryName, setEditingMinistryName] = useState('')
  // const [editingMinistryParentId, setEditingMinistryParentId] = useState('')
  const [ministryDeleteTarget, setMinistryDeleteTarget] = useState<Ministry | null>(null)
  const [ministryDeletePreview, setMinistryDeletePreview] = useState<MinistryDeletePreview | null>(null)
  const [isDeletingMinistry, setIsDeletingMinistry] = useState(false)
  const [activeMapMinistryId, setActiveMapMinistryId] = useState<number | null>(null)
  const [trackingSearch, setTrackingSearch] = useState('')
  const [consejeriaSearch, setConsejeriaSearch] = useState('')
  const [consejeriaForm, setConsejeriaForm] = useState({
    id: '',
    solicitante_person_id: '',
    consejero_person_id: '',
    fecha: toLocalDateKey(new Date()),
    motivo: '',
    observaciones: '',
    estado: 'abierta',
  })
  const calendarReady = [events, eventSchedules, reservations, facilities, musicRepertoires, musicRepertoireSongs, musicSongs].every(
    (source) => source.loaded
  )
  const handleSectionChange = (section: AdminSection) => {
    if (allowedSections.includes(section)) {
      setActiveSection(section)
    }
  }

  const ministriesById = useMemo(() => {
    const map = new Map<number, Ministry>()
    ministries.data.forEach((ministry) => map.set(ministry.id, ministry))
    return map
  }, [ministries.data])

  const ministriesByParent = useMemo(() => {
    const map = new Map<number | null, Ministry[]>()
    ministries.data.forEach((ministry) => {
      const parentId = ministry.parent_id ?? null
      if (!map.has(parentId)) {
        map.set(parentId, [])
      }
      map.get(parentId)?.push(ministry)
    })
    return map
  }, [ministries.data])

  const teamsById = useMemo(() => {
    const map = new Map<number, Team>()
    teams.data.forEach((team) => map.set(team.id, team))
    return map
  }, [teams.data])

  const rolesById = useMemo(() => {
    const map = new Map<number, TeamRole>()
    teamRoles.data.forEach((role) => map.set(role.id, role))
    return map
  }, [teamRoles.data])

  const peopleById = useMemo(() => {
    const map = new Map<number, Person>()
    people.data.forEach((person) => map.set(person.id, person))
    return map
  }, [people.data])

  const eventsById = useMemo(() => {
    const map = new Map<number, Event>()
    events.data.forEach((event) => map.set(event.id, event))
    return map
  }, [events.data])

  const musicSongsById = useMemo(() => {
    const map = new Map<number, Song>()
    musicSongs.data.forEach((song) => map.set(song.id, song))
    return map
  }, [musicSongs.data])

  const worshipObservationByEventId = useMemo(() => {
    const map = new Map<number, string>()

    musicRepertoires.data.forEach((repertoire) => {
      const names = musicRepertoireSongs.data
        .filter((item) => item.repertoire_id === repertoire.id)
        .sort((left, right) => (left.orden ?? 999) - (right.orden ?? 999))
        .map((item) => musicSongsById.get(item.song_id)?.name)
        .filter(Boolean) as string[]

      map.set(repertoire.event_id, names.join(' | '))
    })

    return map
  }, [musicRepertoires.data, musicRepertoireSongs.data, musicSongsById])

  const facilitiesById = useMemo(() => {
    const map = new Map<number, Facility>()
    facilities.data.forEach((facility) => map.set(facility.id, facility))
    return map
  }, [facilities.data])

  const membersByTeam = useMemo(() => {
    const map = new Map<number, TeamMember[]>()
    teamMembers.data.forEach((member) => {
      if (!map.has(member.team_id)) {
        map.set(member.team_id, [])
      }
      map.get(member.team_id)?.push(member)
    })
    return map
  }, [teamMembers.data])

  const membershipsByPerson = useMemo(() => {
    const map = new Map<number, TeamMember[]>()
    teamMembers.data.forEach((member) => {
      if (!map.has(member.person_id)) {
        map.set(member.person_id, [])
      }
      map.get(member.person_id)?.push(member)
    })
    return map
  }, [teamMembers.data])

  const courseNamesById = useMemo(() => {
    const map = new Map<number, string>()
    discipleshipCourses.data.forEach((course) => map.set(course.id, course.name))
    return map
  }, [discipleshipCourses.data])

  const discipleshipByPerson = useMemo(() => {
    const map = new Map<number, PersonDiscipleshipRecord[]>()
    discipleshipRecords.data.forEach((record) => {
      if (!map.has(record.person_id)) {
        map.set(record.person_id, [])
      }
      map.get(record.person_id)?.push(record)
    })
    return map
  }, [discipleshipRecords.data])

  const volunteersByMinistry = useMemo(() => {
    const map = new Map<number, number>()
    teamMembers.data.forEach((member) => {
      const team = teamsById.get(member.team_id)
      const ministryId = team?.ministry_id
      if (!ministryId) return
      map.set(ministryId, (map.get(ministryId) ?? 0) + 1)
    })
    return map
  }, [teamMembers.data, teamsById])

  const volunteersByMinistryChart = useMemo(() => {
    const labels = ministries.data.map((ministry) => ministry.name)
    const data = ministries.data.map((ministry) => volunteersByMinistry.get(ministry.id) ?? 0)
    return {
      labels,
      datasets: [
        {
          label: 'Miembros por ministerio',
          data,
          backgroundColor: 'rgba(124, 92, 255, 0.6)',
          borderColor: 'rgba(124, 92, 255, 1)',
          borderWidth: 1,
          borderRadius: 6,
        },
      ],
    }
  }, [ministries.data, volunteersByMinistry])

  const peopleTrackingRows = useMemo(() => {
    return people.data.map((person) => {
      const age = calculateAge(person.birth_date, ageReferenceNowMs)
      const memberships = membershipsByPerson.get(person.id) ?? []
      const teamsLabel = memberships
        .map((member) => teamsById.get(member.team_id)?.name)
        .filter(Boolean)
        .join(', ')
      const rolesLabel = memberships
        .map((member) => (member.role_id ? rolesById.get(member.role_id)?.name : null))
        .filter(Boolean)
        .join(', ')
      const ministriesLabel = memberships
        .map((member) => {
          const team = teamsById.get(member.team_id)
          return team?.ministry_id ? ministriesById.get(team.ministry_id)?.name : null
        })
        .filter(Boolean)
        .join(', ')
      const discipleshipLabel = (discipleshipByPerson.get(person.id) ?? [])
        .map((record) => courseNamesById.get(record.course_id))
        .filter(Boolean)
        .join(', ')
      return {
        id: person.id,
        name: person.name,
        status: person.status ?? '—',
        gender: person.gender ? (normalizeGender(person.gender) === 'Otros' ? person.gender : normalizeGender(person.gender)) : '—',
        age: age && age > 0 ? age : '—',
        marital_status: person.marital_status ? maritalLabel(person.marital_status) : '—',
        phone: person.phone ?? '—',
        email: person.email ?? '—',
        ministry: ministriesLabel || 'Sin ministerio asignado',
        team: teamsLabel || 'Sin equipo asignado',
        role: rolesLabel || 'Sin rol asignado',
        courses: discipleshipLabel || 'Sin cursos asignados',
      }
    })
  }, [
    people.data,
    membershipsByPerson,
    teamsById,
    rolesById,
    ministriesById,
    discipleshipByPerson,
    courseNamesById,
    ageReferenceNowMs,
  ])

  const filteredTrackingRows = useMemo(() => {
    if (!trackingSearch.trim()) {
      return peopleTrackingRows
    }
    return peopleTrackingRows.filter((row) =>
      matchesWords([row.name, row.email, row.phone, row.ministry, row.team, row.role, row.status].join(' '), trackingSearch)
    )
  }, [peopleTrackingRows, trackingSearch])

  const demographicSummary = useMemo(() => {
    const genderCounts = { Masculino: 0, Femenino: 0, Otros: 0 }
    const maritalCounts = new Map<string, number>()
    const ageBuckets = {
      '0-12': 0,
      '13-17': 0,
      '18-25': 0,
      '26-35': 0,
      '36-50': 0,
      '51+': 0,
      'Sin dato': 0,
    }
    const ageByGender = {
      Masculino: { ...ageBuckets },
      Femenino: { ...ageBuckets },
    }

    people.data.forEach((person) => {
      // Normaliza: los datos guardan "masculino", "Masculino", "M", etc.
      const gender = normalizeGender(person.gender)
      if (gender === 'Masculino') {
        genderCounts.Masculino += 1
      } else if (gender === 'Femenino') {
        genderCounts.Femenino += 1
      } else {
        genderCounts.Otros += 1
      }

      const marital = maritalLabel(person.marital_status)
      maritalCounts.set(marital, (maritalCounts.get(marital) ?? 0) + 1)

      if (!person.birth_date) {
        ageBuckets['Sin dato'] += 1
        if (gender === 'Masculino' || gender === 'Femenino') {
          ageByGender[gender]['Sin dato'] += 1
        }
      } else {
        const age = calculateAge(person.birth_date, ageReferenceNowMs)
        if (age === null) {
          ageBuckets['Sin dato'] += 1
          if (gender === 'Masculino' || gender === 'Femenino') {
            ageByGender[gender]['Sin dato'] += 1
          }
          return
        }
        if (age <= 12) ageBuckets['0-12'] += 1
        else if (age <= 17) ageBuckets['13-17'] += 1
        else if (age <= 25) ageBuckets['18-25'] += 1
        else if (age <= 35) ageBuckets['26-35'] += 1
        else if (age <= 50) ageBuckets['36-50'] += 1
        else ageBuckets['51+'] += 1
        if (gender === 'Masculino' || gender === 'Femenino') {
          if (age <= 12) ageByGender[gender]['0-12'] += 1
          else if (age <= 17) ageByGender[gender]['13-17'] += 1
          else if (age <= 25) ageByGender[gender]['18-25'] += 1
          else if (age <= 35) ageByGender[gender]['26-35'] += 1
          else if (age <= 50) ageByGender[gender]['36-50'] += 1
          else ageByGender[gender]['51+'] += 1
        }
      }
    })

    const maritalList = Array.from(maritalCounts.entries()).sort((a, b) => b[1] - a[1])

    return {
      total: people.data.length,
      genderCounts,
      ageBuckets,
      ageByGender,
      maritalList,
    }
  }, [people.data, ageReferenceNowMs])

  const serversCount = useMemo(() => {
    return new Set(teamMembers.data.map((member) => member.person_id)).size
  }, [teamMembers.data])

  const serverPeople = useMemo(() => {
    const serverIds = new Set(teamMembers.data.map((member) => member.person_id))
    return people.data.filter((person) => serverIds.has(person.id))
  }, [people.data, teamMembers.data])

  const genderDoughnut = useMemo(
    () => buildGenderDoughnut(demographicSummary.genderCounts),
    [demographicSummary.genderCounts]
  )

  const agePyramid = useMemo(
    () => buildAgePyramid(demographicSummary.ageBuckets, demographicSummary.ageByGender),
    [demographicSummary.ageBuckets, demographicSummary.ageByGender]
  )

  const maritalDoughnut = useMemo(
    () => buildMaritalDoughnut(demographicSummary.maritalList),
    [demographicSummary.maritalList]
  )

  const calendarDays = useMemo(() => buildCalendarDays(calendarMonth), [calendarMonth])

  const calendarMonthLabel = useMemo(() => {
    return new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' }).format(
      calendarMonth
    )
  }, [calendarMonth])

  const calendarItemsByDate = useMemo(
    () =>
      buildCalendarItemsByDate(
        events.data,
        reservations.data,
        facilitiesById,
        eventsById,
        ministriesById
      ),
    [events.data, reservations.data, facilitiesById, eventsById, ministriesById]
  )

  const timelineByEventId = useMemo(() => {
    const map = new Map<number, string>()
    eventSchedules.data.forEach((item) => {
      const defaultObservation = item.observacion ?? ''
      const observation = isWorshipTimelineType(item.tipo)
        ? (worshipObservationByEventId.get(item.event_id) ?? '')
        : defaultObservation
      const line = `${(item.inicio ?? '').split('T')[1]?.slice(0, 5) ?? '--:--'}-${
        (item.fin ?? '').split('T')[1]?.slice(0, 5) ?? '--:--'
      } | ${item.tipo ?? ''} | ${observation} | ${item.encargado_person_id ?? ''}`
      if (!map.has(item.event_id)) {
        map.set(item.event_id, line)
      } else {
        map.set(item.event_id, `${map.get(item.event_id)}\n${line}`)
      }
    })
    return map
  }, [eventSchedules.data, worshipObservationByEventId])

  const reservationByEventId = useMemo(() => {
    const map = new Map<number, Reservation>()
    reservations.data.forEach((reservation) => {
      if (reservation.event_id && !map.has(reservation.event_id)) {
        map.set(reservation.event_id, reservation)
      }
    })
    return map
  }, [reservations.data])

  // Resumen: solo lo que todavía se puede atender (de hoy en adelante).
  const todayKey = toLocalDateKey(new Date())
  const upcomingEvents = useMemo(() => {
    const limit = new Date()
    limit.setDate(limit.getDate() + 7)
    const limitKey = toLocalDateKey(limit)
    return events.data
      .filter((event) => {
        const day = (event.date ?? '').split('T')[0]
        return day >= todayKey && day <= limitKey
      })
      .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
  }, [events.data, todayKey])

  const pendingReservations = useMemo(
    () =>
      reservations.data
        .filter(
          (reservation) =>
            (reservation.estado ?? '').toLowerCase() === 'pendiente' &&
            (reservation.inicio ?? '').split('T')[0] >= todayKey
        )
        .sort((a, b) => (a.inicio ?? '').localeCompare(b.inicio ?? '')),
    [reservations.data, todayKey]
  )

  const eventsWithoutReservation = useMemo(() => {
    const reservedEventIds = new Set(
      reservations.data.map((reservation) => reservation.event_id).filter(Boolean) as number[]
    )
    return events.data
      .filter((event) => !reservedEventIds.has(event.id) && (event.date ?? '').split('T')[0] >= todayKey)
      .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
      .slice(0, 5)
  }, [events.data, reservations.data, todayKey])

  const participationChart = useMemo(
    () => buildAttendanceChart(attendanceHistory.data),
    [attendanceHistory.data]
  )

  const attendanceHistoryWithEvents = useMemo(
    () => attendanceHistory.data.map((item) => ({
      ...item,
      event_name: item.event_id ? eventsById.get(item.event_id)?.name ?? 'Evento no encontrado' : 'Sin evento',
    })),
    [attendanceHistory.data, eventsById]
  )

  const chartOptions = defaultChartOptions

  const handleCreateMinistry = async (event: FormEvent) => {
    event.preventDefault()
    setActionStatus(null)
    try {
      await postJson(buildUrl('ministries', '/ministries'), {
        name: ministryForm.name,
        description: ministryForm.description || null,
        parent_id: ministryForm.parent_id ? Number(ministryForm.parent_id) : null,
      })
      setMinistryForm({ name: '', description: '', parent_id: '' })
      ministries.refresh()
      setActionStatus('Ministerio creado')
    } catch (err) {
      setActionStatus(err instanceof Error ? err.message : 'Error creando ministerio')
    }
  }

  const handleCreateConsejeria = async (event: FormEvent): Promise<boolean> => {
    event.preventDefault()
    setActionStatus(null)
    try {
      const payload = {
        solicitante_person_id: Number(consejeriaForm.solicitante_person_id),
        consejero_person_id: consejeriaForm.consejero_person_id ? Number(consejeriaForm.consejero_person_id) : null,
        fecha: consejeriaForm.fecha,
        motivo: consejeriaForm.motivo,
        observaciones: consejeriaForm.observaciones || null,
        estado: consejeriaForm.estado || null,
      }
      if (consejeriaForm.id) {
        await fetchJson(buildUrl('consejeria', `/consejerias/${consejeriaForm.id}`), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
      } else {
        await postJson(buildUrl('consejeria', '/consejerias'), payload)
      }
      setConsejeriaForm({
        id: '',
        solicitante_person_id: '',
        consejero_person_id: '',
        fecha: toLocalDateKey(new Date()),
        motivo: '',
        observaciones: '',
        estado: 'abierta',
      })
      consejerias.refresh()
      setActionStatus(consejeriaForm.id ? 'Consejería actualizada' : 'Consejería creada')
      return true
    } catch (err) {
      setActionStatus(err instanceof Error ? err.message : 'Error guardando consejería')
      return false
    }
  }

  const handleStartEditConsejeria = (id: number) => {
    const item = consejerias.data.find((row) => row.id === id)
    if (!item) return
    setConsejeriaForm({
      id: String(item.id),
      solicitante_person_id: String(item.solicitante_person_id),
      consejero_person_id: item.consejero_person_id ? String(item.consejero_person_id) : '',
      fecha: item.fecha,
      motivo: item.motivo,
      observaciones: item.observaciones ?? '',
      estado: item.estado ?? 'abierta',
    })
  }

  const handleCancelConsejeriaEdit = () => {
    setConsejeriaForm({
      id: '',
      solicitante_person_id: '',
      consejero_person_id: '',
      fecha: toLocalDateKey(new Date()),
      motivo: '',
      observaciones: '',
      estado: 'abierta',
    })
  }

  const handleCloseConsejeria = async (id: number) => {
    const item = consejerias.data.find((row) => row.id === id)
    if (!item) return
    setActionStatus(null)
    try {
      await fetchJson(buildUrl('consejeria', `/consejerias/${id}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          solicitante_person_id: item.solicitante_person_id,
          consejero_person_id: item.consejero_person_id,
          fecha: item.fecha,
          motivo: item.motivo,
          observaciones: item.observaciones ?? null,
          estado: 'cerrada',
        }),
      })
      consejerias.refresh()
      setActionStatus('Consejería cerrada')
    } catch (err) {
      setActionStatus(err instanceof Error ? err.message : 'Error cerrando consejería')
    }
  }

  // const handleStartEditMinistry = (ministry: Ministry) => {
  //   setEditingMinistryId(ministry.id)
  //   setEditingMinistryName(ministry.name)
  //   setEditingMinistryParentId(ministry.parent_id ? String(ministry.parent_id) : '')
  // }

  // const handleCancelEditMinistry = () => {
  //   setEditingMinistryId(null)
  //   setEditingMinistryName('')
  //   setEditingMinistryParentId('')
  // }

  // const handleSaveMinistryName = async (ministry: Ministry) => {
  //   setActionStatus(null)
  //   try {
  //     await fetchJson(buildUrl('ministries', `/ministries/${ministry.id}`), {
  //       method: 'PUT',
  //       headers: { 'Content-Type': 'application/json' },
  //       body: JSON.stringify({
  //         name: editingMinistryName,
  //         description: ministry.description ?? null,
  //         parent_id: editingMinistryParentId ? Number(editingMinistryParentId) : null,
  //       }),
  //     })
  //     setEditingMinistryId(null)
  //     setEditingMinistryName('')
  //     setEditingMinistryParentId('')
  //     ministries.refresh()
  //     setActionStatus('Ministerio actualizado')
  //   } catch (err) {
  //     setActionStatus(err instanceof Error ? err.message : 'Error actualizando ministerio')
  //   }
  // }

  const handleDeleteMinistry = async (ministry: Ministry) => {
    setActionStatus(null)
    try {
      const preview = await fetchJson<MinistryDeletePreview>(
        buildUrl('ministries', `/ministries/${ministry.id}/delete-preview`)
      )

      setMinistryDeleteTarget(ministry)
      setMinistryDeletePreview(preview)
    } catch (err) {
      setActionStatus(formatApiError(err, 'Error preparando eliminación del ministerio'))
    }
  }

  const closeMinistryDeleteModal = () => {
    if (isDeletingMinistry) return
    setMinistryDeleteTarget(null)
    setMinistryDeletePreview(null)
  }

  const confirmDeleteMinistry = async () => {
    if (!ministryDeleteTarget || !ministryDeletePreview) return
    setActionStatus(null)
    setIsDeletingMinistry(true)
    try {
      const deletePath = ministryDeletePreview.requires_cascade
        ? `/ministries/${ministryDeleteTarget.id}?cascade=true`
        : `/ministries/${ministryDeleteTarget.id}`

      const result = await fetchJson<MinistryDeleteResult>(buildUrl('ministries', deletePath), {
        method: 'DELETE',
      })

      if (editingMinistryId === ministryDeleteTarget.id) {
        setEditingMinistryId(null)
        // setEditingMinistryName('')
        // setEditingMinistryParentId('')
      }

      setMinistryDeleteTarget(null)
      setMinistryDeletePreview(null)
      ministries.refresh()
      teams.refresh()
      teamRoles.refresh()
      teamMembers.refresh()

      if (result.cascade && result.summary) {
        setActionStatus(
          `Ministerio eliminado en cascada. Equipos: ${result.summary.teams_deleted}, roles: ${result.summary.team_roles_deleted}, asignaciones: ${result.summary.team_members_deleted}`
        )
      } else {
        setActionStatus('Ministerio eliminado')
      }
    } catch (err) {
      setActionStatus(formatApiError(err, 'Error eliminando ministerio'))
    } finally {
      setIsDeletingMinistry(false)
    }
  }

  const handleCalendarCombinedClear = () => {
    setCalendarEventForm({
      id: '',
      name: '',
      date: '',
      ministry_id: '',
      schedule: '',
      is_worship: false,
      timeline_blocks: '',
      audience: 'general',
      team_id: '',
    })
    setCalendarReservationForm({
      id: '',
      facility_id: '',
      event_id: '',
      inicio: '',
      fin: '',
      responsable_person_id: '',
      estado: '',
    })
    setReservationStartTime('')
    setReservationEndTime('')
    setResponsableName('')
  }

  const handleCalendarCombinedSubmit = async (event: FormEvent): Promise<boolean> => {
    event.preventDefault()
    setActionStatus(null)
    try {
      if (!calendarEventForm.name) {
        setActionStatus('Completa el nombre del evento')
        return false
      }
      if (!calendarEventForm.date) {
        setActionStatus('Elige la fecha del evento')
        return false
      }

      // Horario de la reserva: el que se escribió, o el que cubre el cronograma.
      const timelineSpan = timelineSpanOf(calendarEventForm.timeline_blocks)
      const reservationStart = reservationStartTime || timelineSpan?.start || ''
      const reservationEnd = reservationEndTime || timelineSpan?.end || ''
      // La reserva de espacio es opcional: sin espacio elegido, el evento se guarda solo.
      const withSpace = Boolean(calendarReservationForm.facility_id)
      if (withSpace && (!reservationStart || !reservationEnd)) {
        setActionStatus('Indica el horario: agrega bloques al cronograma o escribe inicio y fin de la reserva')
        return false
      }
      if (withSpace && reservationStart >= reservationEnd) {
        setActionStatus('La hora de inicio de la reserva debe ser antes de la hora de fin')
        return false
      }

      const currentEventId = calendarEventForm.id ? Number(calendarEventForm.id) : null
      // Un evento, una reserva: si el evento ya tiene una y no se cargó, se actualiza esa en vez de crear otra.
      const reservationId =
        (calendarReservationForm.id ? Number(calendarReservationForm.id) : null) ??
        (currentEventId
          ? reservations.data.find((item) => item.event_id === currentEventId)?.id ?? null
          : null)

      const conflict = withSpace && findReservationConflict(
        reservations.data,
        Number(calendarReservationForm.facility_id),
        calendarEventForm.date,
        reservationStart,
        reservationEnd,
        reservationId ?? undefined
      )
      if (conflict) {
        const facilityName = facilitiesById.get(conflict.facility_id)?.name ?? 'El espacio'
        const otherEvent = conflict.event_id ? eventsById.get(conflict.event_id)?.name : undefined
        setActionStatus(
          `${facilityName} ya está reservado de ${timeOf(conflict.inicio)} a ${timeOf(conflict.fin)}${otherEvent ? ` para «${otherEvent}»` : ''}. Elige otro espacio u horario.`
        )
        return false
      }

      // La fecha del evento guarda también la hora de inicio (la usan el calendario y la app de músicos).
      const originalTime = currentEventId ? timeOf(eventsById.get(currentEventId)?.date) : ''
      const eventStartTime = timelineSpan?.start || originalTime || reservationStart || '00:00'

      const eventPayload = {
        name: calendarEventForm.name,
        date: `${calendarEventForm.date}T${eventStartTime}:00`,
        ministry_id: calendarEventForm.ministry_id ? Number(calendarEventForm.ministry_id) : null,
        schedule: calendarEventForm.schedule || null,
        is_worship: calendarEventForm.is_worship,
        audience: calendarEventForm.audience,
        team_id: calendarEventForm.audience === 'team' && calendarEventForm.team_id ? Number(calendarEventForm.team_id) : null,
      }

      let eventId = calendarEventForm.id ? Number(calendarEventForm.id) : null

      if (eventId) {
        await fetchJson(buildUrl('events', `/events/${eventId}`), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(eventPayload),
        })
      } else {
        const created = await postJson(buildUrl('events', '/events'), eventPayload)
        eventId = (created as Event).id
      }

      if (!eventId) {
        setActionStatus('No se pudo determinar el evento para la reserva')
        return false
      }

      const timelineLines = calendarEventForm.timeline_blocks
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)

      if (timelineLines.length && !calendarEventForm.date) {
        setActionStatus('Define la fecha del evento para guardar el cronograma')
        return false
      }

      const parsedTimeline = timelineLines.map((line) => {
        const [timePart, rawType, rawObservation = '', rawEncargadoId = ''] = line
          .split('|')
          .map((item) => item.trim())
        const observation = rawObservation
        const [startTime, endTime] = (timePart ?? '').split('-').map((item) => item.trim())
        if (!startTime || !endTime) {
          throw new Error(`Formato inválido en cronograma: ${line}`)
        }
        return {
          inicio: `${calendarEventForm.date}T${startTime}`,
          fin: `${calendarEventForm.date}T${endTime}`,
          tipo: rawType || 'general',
          observacion: observation,
          encargado_person_id: rawEncargadoId ? Number(rawEncargadoId) : null,
        }
      })

      const hasWorshipBlock = parsedTimeline.some((block) => isWorshipTimelineType(block.tipo))
      let ensuredRepertoireId: number | null = null
      if (hasWorshipBlock) {
        const existingRepertoire = musicRepertoires.data.find((item) => item.event_id === eventId)
        if (!existingRepertoire) {
          const created = await postJson(buildUrl('music', '/repertoires'), { event_id: eventId })
          ensuredRepertoireId = (created as { id: number }).id
        } else {
          ensuredRepertoireId = existingRepertoire.id
        }
      }

      const worshipObservation = (() => {
        if (!ensuredRepertoireId) return ''
        const names = musicRepertoireSongs.data
          .filter((item) => item.repertoire_id === ensuredRepertoireId)
          .sort((left, right) => (left.orden ?? 999) - (right.orden ?? 999))
          .map((item) => musicSongsById.get(item.song_id)?.name)
          .filter(Boolean) as string[]
        return names.join(' | ')
      })()

      const timelineToSave = parsedTimeline.map((block) =>
        isWorshipTimelineType(block.tipo)
          ? { ...block, observacion: worshipObservation }
          : block
      )

      const existingSchedules = eventSchedules.data.filter((item) => item.event_id === eventId)
      for (const existingSchedule of existingSchedules) {
        await fetchJson(buildUrl('events', `/event-schedules/${existingSchedule.id}`), {
          method: 'DELETE',
        })
      }
      for (const block of timelineToSave) {
        await postJson(buildUrl('events', '/event-schedules'), {
          event_id: eventId,
          inicio: block.inicio,
          fin: block.fin,
          tipo: block.tipo,
          observacion: block.observacion || null,
          encargado_person_id: block.encargado_person_id,
        })
      }

      if (!withSpace) {
        // Se quitó el espacio de un evento que tenía reserva: se libera.
        if (reservationId) {
          await fetchJson(buildUrl('calendar', `/reservations/${reservationId}`), { method: 'DELETE' })
        }
        setActionStatus(calendarEventForm.id ? 'Evento actualizado' : 'Evento creado')
        handleCalendarCombinedClear()
        events.refresh()
        reservations.refresh()
        eventSchedules.refresh()
        musicRepertoires.refresh()
        return true
      }

      const reservationDate = calendarEventForm.date
      const inicio = `${reservationDate}T${reservationStart}`
      const fin = `${reservationDate}T${reservationEnd}`

      const reservationPayload = {
        facility_id: Number(calendarReservationForm.facility_id),
        event_id: eventId,
        inicio,
        fin,
        responsable_person_id: calendarReservationForm.responsable_person_id
          ? Number(calendarReservationForm.responsable_person_id)
          : null,
        estado: calendarReservationForm.estado || null,
      }

      if (reservationId) {
        await fetchJson(buildUrl('calendar', `/reservations/${reservationId}`), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(reservationPayload),
        })
        setActionStatus('Evento y reserva actualizados')
      } else {
        await postJson(buildUrl('calendar', '/reservations'), reservationPayload)
        setActionStatus('Evento y reserva creados')
      }

      handleCalendarCombinedClear()
      events.refresh()
      reservations.refresh()
      eventSchedules.refresh()
      musicRepertoires.refresh()
      return true
    } catch (err) {
      setActionStatus(err instanceof Error ? err.message : 'Error guardando evento y reserva')
      return false
    }
  }

  const handleCalendarCombinedDelete = async (): Promise<boolean> => {
    if (!calendarReservationForm.id && !calendarEventForm.id) return false
    setActionStatus(null)
    try {
      if (calendarEventForm.id) {
        // El servidor libera también su reserva, sus turnos y su banda.
        await fetchJson(buildUrl('events', `/events/${calendarEventForm.id}`), { method: 'DELETE' })
      } else {
        await fetchJson(buildUrl('calendar', `/reservations/${calendarReservationForm.id}`), { method: 'DELETE' })
      }
      handleCalendarCombinedClear()
      events.refresh()
      reservations.refresh()
      setActionStatus(calendarReservationForm.id ? 'Evento y reserva eliminados' : 'Evento eliminado')
      return true
    } catch (err) {
      setActionStatus(err instanceof Error ? err.message : 'Error eliminando evento y reserva')
      return false
    }
  }

  const handleCalendarDayClick = (date: string) => {
    setCalendarEventForm((prev) => ({ ...prev, date, timeline_blocks: prev.timeline_blocks ?? '' }))
    // Sin horario fijo: la reserva toma el horario del cronograma salvo que se indique otro.
    setCalendarReservationForm((prev) => ({ ...prev, inicio: '', fin: '' }))
    setReservationStartTime('')
    setReservationEndTime('')
  }

  const handleCreateTeam = async (event: FormEvent<HTMLFormElement>, ministryId?: number) => {
    event.preventDefault()
    setActionStatus(null)
    try {
      await postJson(buildUrl('ministries', '/teams'), {
        name: teamForm.name,
        ministry_id: teamForm.ministry_id ? Number(teamForm.ministry_id) : ministryId,
        description: teamForm.description || null,
      })
      setTeamForm({ name: '', ministry_id: '', description: '' })
      teams.refresh()
      setActionStatus('Equipo creado')
    } catch (err) {
      setActionStatus(err instanceof Error ? err.message : 'Error creando equipo')
    }
  }

  const handleCreateMinistryRole = async (event: FormEvent<HTMLFormElement>, ministryId?: number) => {
    event.preventDefault()
    setActionStatus(null)
    try {
      const payload = {
        name: ministryRoleForm.name,
        level: ministryRoleForm.level ? Number(ministryRoleForm.level) : null,
        ministry_id: ministryRoleForm.ministry_id ? Number(ministryRoleForm.ministry_id) : ministryId,
      }
      await postJson(buildUrl('ministries', '/team-roles'), payload)
      setMinistryRoleForm({ name: '', level: '', ministry_id: '' })
      teamRoles.refresh()
      setActionStatus('Rol del ministerio creado')
    } catch (err) {
      setActionStatus(err instanceof Error ? err.message : 'Error guardando rol')
    }
  }

  const handleCreateAttendanceReport = async (payload: { fecha: string; event_id: number | null; total_visitantes: number; total_servidores: number }) => {
    setActionStatus(null)
    try {
      await postJson(buildUrl('reports', '/reports/attendance/history'), payload)
      attendance.refresh()
      attendanceHistory.refresh()
      setActionStatus('Reporte de asistencia guardado')
    } catch (err) {
      setActionStatus(err instanceof Error ? err.message : 'Error guardando reporte de asistencia')
      throw err
    }
  }

  const handleUpdateAttendanceReport = async (id: number, payload: { fecha: string; event_id: number | null; total_visitantes: number; total_servidores: number }) => {
    setActionStatus(null)
    try {
      await fetchJson(buildUrl('reports', `/reports/attendance/history/${id}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      attendance.refresh()
      attendanceHistory.refresh()
      setActionStatus('Reporte de asistencia actualizado')
    } catch (err) {
      setActionStatus(err instanceof Error ? err.message : 'Error actualizando reporte de asistencia')
      throw err
    }
  }

  const handleDeleteAttendanceReport = async (id: number) => {
    setActionStatus(null)
    try {
      await fetchJson(buildUrl('reports', `/reports/attendance/history/${id}`), {
        method: 'DELETE',
      })
      attendance.refresh()
      attendanceHistory.refresh()
      setActionStatus('Reporte de asistencia eliminado')
    } catch (err) {
      setActionStatus(err instanceof Error ? err.message : 'Error eliminando reporte de asistencia')
      throw err
    }
  }

  return (
    <div className="app">
      <AdminSidebar activeSection={activeSection} visibleSections={allowedSections} setActiveSection={handleSectionChange} onLogout={onLogout} />

      <main className="main">
          <AdminHeader />

        {moduleSections.length === 0 && (
          <Panel title="Sin acceso" subtitle="Tu usuario no tiene módulos asignados en Administración.">
            Solicita a un administrador que te asigne permisos para esta vista.
          </Panel>
        )}

        <ErrorBoundary scope="section" resetKey={activeSection}>
        <Suspense fallback={<div className="loading">Cargando…</div>}>
        {allowedSections.includes('resumen') && activeSection === 'resumen' && (
          <DashboardSummary
            ministriesCount={ministries.data.length}
            peopleCount={people.data.length}
            participationTotal={participation.data.total_activos}
            upcomingEvents={upcomingEvents}
            pendingReservations={pendingReservations}
            facilitiesCount={facilities.data.length}
            reservationByEventId={reservationByEventId}
            facilitiesById={facilitiesById}
            ministriesById={ministriesById}
            eventsWithoutReservation={eventsWithoutReservation}
            onNavigate={(section) => handleSectionChange(section)}
          />
        )}
        {allowedSections.includes('usuarios') && activeSection === 'usuarios' && <AdminUsersPanel />}

        {actionStatus && <div className="notice">{actionStatus}</div>}

        {allowedSections.includes('ministerios') && activeSection === 'ministerios' && (
          <MinistriesPanel
            ministries={ministries.data}
            ministriesLoading={ministries.loading}
            ministriesError={ministries.error}
            teams={teams.data}
            teamRoles={teamRoles.data}
            teamMembers={teamMembers.data}
            people={people.data}
            teamsById={teamsById}
            rolesById={rolesById}
            peopleById={peopleById}
            membersByTeam={membersByTeam}
            handleDeleteMinistry={handleDeleteMinistry}
            ministryForm={ministryForm}
            setMinistryForm={setMinistryForm}
            teamForm={teamForm}
            setTeamForm={setTeamForm}
            ministryRoleForm={ministryRoleForm}
            setMinistryRoleForm={setMinistryRoleForm}
            handleCreateMinistry={handleCreateMinistry}
            handleCreateTeam={handleCreateTeam}
            handleCreateMinistryRole={handleCreateMinistryRole}
            onMembersChanged={() => {
              teamMembers.refresh()
              people.refresh()
            }}
          />
        )}

        {ministryDeleteTarget && ministryDeletePreview && (
          <div className="modal-backdrop" onClick={closeMinistryDeleteModal}>
            <div className="modal" role="dialog" aria-modal="true" aria-label="Eliminar ministerio" onClick={(event) => event.stopPropagation()}>
              <div className="modal-header">
                <h3>Eliminar ministerio</h3>
                <button className="action-button ghost" type="button" onClick={closeMinistryDeleteModal} disabled={isDeletingMinistry} aria-label="Cerrar" data-dialog-close>✕</button>
              </div>
              <p style={{ margin: '8px 0 14px' }}>
                Se eliminará <strong>{ministryDeleteTarget.name}</strong>
                {ministryDeletePreview.requires_cascade ? ' con borrado en cascada:' : '.'}
              </p>
              {ministryDeletePreview.requires_cascade && (
                <ul style={{ margin: '0 0 16px 18px', padding: 0, display: 'grid', gap: 6 }}>
                  <li>Equipos: {ministryDeletePreview.teams}</li>
                  <li>Roles: {ministryDeletePreview.team_roles}</li>
                  <li>Asignaciones de equipos: {ministryDeletePreview.team_members}</li>
                  <li>Desasignaciones de rol: {ministryDeletePreview.members_with_role_links}</li>
                  <li>Ministerios hijos sin padre: {ministryDeletePreview.child_ministries}</li>
                </ul>
              )}
              <div className="row-actions">
                <button className="action-button ghost" type="button" onClick={closeMinistryDeleteModal} disabled={isDeletingMinistry}>
                  Cancelar
                </button>
                <button className="action-button danger" type="button" onClick={confirmDeleteMinistry} disabled={isDeletingMinistry}>
                  {isDeletingMinistry ? 'Eliminando…' : 'Confirmar eliminación'}
                </button>
              </div>
            </div>
          </div>
        )}

        {allowedSections.includes('seguimiento') && activeSection === 'seguimiento' && (
          <TrackingPanel
            demographicTotal={demographicSummary.total}
            serversCount={serversCount}
            genderDoughnut={genderDoughnut}
            agePyramid={agePyramid}
            maritalDoughnut={maritalDoughnut}
            maritalHasData={demographicSummary.maritalList.length > 0}
            trackingSearch={trackingSearch}
            setTrackingSearch={setTrackingSearch}
            filteredTrackingRows={filteredTrackingRows as Record<string, unknown>[]}
            peopleLoading={people.loading}
            teamMembersLoading={teamMembers.loading}
            peopleError={people.error}
            peopleById={peopleById}
            canEditPeople={canEditPeople}
            onPeopleChanged={people.refresh}
          />
        )}

        {allowedSections.includes('comunicados') && activeSection === 'comunicados' && (
          <section className="section-grid">
            <AnnouncementsPanel ministries={ministries.data} teams={teams.data} />
          </section>
        )}

        {allowedSections.includes('consejerias') && activeSection === 'consejerias' && (
          <ConsejeriaPanel
            consejerias={consejerias.data}
            consejeriasLoading={consejerias.loading}
            consejeriasError={consejerias.error}
            people={people.data}
            serverPeople={serverPeople}
            peopleById={peopleById}
            consejeriaForm={consejeriaForm}
            setConsejeriaForm={setConsejeriaForm}
            consejeriaSearch={consejeriaSearch}
            setConsejeriaSearch={setConsejeriaSearch}
            handleCreateConsejeria={handleCreateConsejeria}
            handleStartEditConsejeria={handleStartEditConsejeria}
            handleCloseConsejeria={handleCloseConsejeria}
            handleCancelConsejeriaEdit={handleCancelConsejeriaEdit}
          />
        )}

        {/* Editar un evento sin su cronograma o su reserva cargados los pisaría: se espera a tenerlos. */}
        {allowedSections.includes('calendario') && activeSection === 'calendario' && !calendarReady && (
          <div className="loading">Cargando calendario…</div>
        )}
        {allowedSections.includes('calendario') && activeSection === 'calendario' && calendarReady && (
          <CalendarPanel
            calendarMonthLabel={calendarMonthLabel}
            calendarDays={calendarDays}
            calendarItemsByDate={calendarItemsByDate}
            onPrevMonth={() =>
              setCalendarMonth(
                new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1)
              )
            }
            onNextMonth={() =>
              setCalendarMonth(
                new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1)
              )
            }
            onDayClick={handleCalendarDayClick}
            eventsById={eventsById}
            reservations={reservations.data}
            peopleById={peopleById}
            timelineByEventId={timelineByEventId}
            calendarEventForm={calendarEventForm}
            setCalendarEventForm={setCalendarEventForm}
            calendarReservationForm={calendarReservationForm}
            setCalendarReservationForm={setCalendarReservationForm}
            reservationStartTime={reservationStartTime}
            setReservationStartTime={setReservationStartTime}
            reservationEndTime={reservationEndTime}
            setReservationEndTime={setReservationEndTime}
            responsableName={responsableName}
            setResponsableName={setResponsableName}
            ministries={ministries.data}
            teams={teams.data}
            facilities={facilities.data}
            people={people.data}
            serverPeople={serverPeople}
            onSubmit={handleCalendarCombinedSubmit}
            onClear={handleCalendarCombinedClear}
            onDelete={handleCalendarCombinedDelete}
            statusMessage={actionStatus}
          />
        )}

        {allowedSections.includes('metricas') && activeSection === 'metricas' && (
          <MetricsPanel
            teamMembersCount={teamMembers.data.length}
            volunteersByMinistrySize={volunteersByMinistry.size}
            rolesAverage={
              ministries.data.length
                ? Math.round((teamRoles.data.length / ministries.data.length) * 10) / 10
                : 0
            }
            volunteersByMinistryChart={volunteersByMinistryChart}
            demographicTotal={demographicSummary.total}
            serversCount={serversCount}
            genderDoughnut={genderDoughnut}
            agePyramid={agePyramid}
            maritalDoughnut={maritalDoughnut}
            maritalHasData={demographicSummary.maritalList.length > 0}
            attendanceHistory={{ ...attendanceHistory, data: attendanceHistoryWithEvents }}
            participationChart={participationChart}
            chartOptions={chartOptions}
            events={events.data}
            attendanceTotals={attendance.data}
            onCreateAttendanceReport={handleCreateAttendanceReport}
            onUpdateAttendanceReport={handleUpdateAttendanceReport}
            onDeleteAttendanceReport={handleDeleteAttendanceReport}
          />
        )}

        {allowedSections.includes('mapa') && activeSection === 'mapa' && (
          <MapPanel
            ministries={ministries.data}
            ministriesByParent={ministriesByParent}
            teams={teams.data}
            membersByTeam={membersByTeam}
            rolesById={rolesById}
            peopleById={peopleById}
            activeMapMinistryId={activeMapMinistryId}
            setActiveMapMinistryId={setActiveMapMinistryId}
          />
        )}

        {allowedSections.includes('proveedores') && activeSection === 'proveedores' && <VendorsPanel />}
        {allowedSections.includes('voluntarios') && activeSection === 'voluntarios' && <VolunteerShiftsPanel />}
        {activeSection === 'agenda' && <MyAgenda />}
        </Suspense>
        </ErrorBoundary>
      </main>
    </div>
  )
}

export default AdminApp
