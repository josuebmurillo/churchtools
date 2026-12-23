import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import type { MultitrackStem, Song } from '../types'
import {
  SONG_STATUSES,
  SONG_STATUS_DESCRIPTIONS,
  SONG_STATUS_LABELS,
  SONG_TAGS,
  SONG_TAG_DESCRIPTIONS,
  SONG_TAG_LABELS,
  isSongStatus,
  songTagsOf,
  type SongStatus,
  type SongTag,
} from '../utils/songStatus'

export type MediaProvider = 'youtube' | 'soundcloud' | 'spotify' | 'apple' | 'unknown'

// Filtro: todas, un estado, una etiqueta o canciones sin estado.
type LibraryFilter = SongStatus | SongTag | 'todas' | 'sin_estado'
type LibrarySort = 'az' | 'za' | 'estado' | 'recientes'
type LibraryView = 'tarjetas' | 'lista'

const FILTERS: LibraryFilter[] = ['todas', ...SONG_STATUSES, ...SONG_TAGS, 'sin_estado']
const PAGE_SIZE = 60
const PREFS_KEY = 'music_library_prefs_v1'

const PROVIDER_LABELS: Record<MediaProvider, string> = {
  youtube: 'YouTube',
  soundcloud: 'SoundCloud',
  spotify: 'Spotify',
  apple: 'Apple Music',
  unknown: 'Sin enlace',
}

const filterLabel = (filter: LibraryFilter) =>
  filter === 'todas'
    ? 'Todas'
    : filter === 'sin_estado'
      ? 'Sin estado'
      : isSongStatus(filter)
        ? SONG_STATUS_LABELS[filter]
        : SONG_TAG_LABELS[filter]

const filterDescription = (filter: LibraryFilter) =>
  filter === 'todas'
    ? 'Todas las canciones de la biblioteca.'
    : filter === 'sin_estado'
      ? 'Canciones a las que aún no se les asignó estado.'
      : isSongStatus(filter)
        ? SONG_STATUS_DESCRIPTIONS[filter]
        : SONG_TAG_DESCRIPTIONS[filter]

const matchesFilter = (song: Song, filter: LibraryFilter) => {
  if (filter === 'todas') return true
  if (filter === 'sin_estado') return !isSongStatus(song.status)
  if (isSongStatus(filter)) return song.status === filter
  return songTagsOf(song.tags).includes(filter)
}

const statusOrder = (song: Song) =>
  isSongStatus(song.status) ? SONG_STATUSES.indexOf(song.status) : SONG_STATUSES.length

// Notas para directores: la parte de las notas que empieza con "Directores:".
const directorNote = (song: Song) =>
  song.notes
    ?.split('\n')
    .find((line) => line.startsWith('Directores:'))
    ?.replace(/^Directores:\s*/, '') ?? ''

const artistLine = (song: Song) =>
  song.version_artist && song.author && song.version_artist !== song.author
    ? `${song.version_artist} · orig. ${song.author}`
    : (song.version_artist ?? song.author ?? 'Intérprete no definido')

const readPrefs = (): { filter: LibraryFilter; sort: LibrarySort; view: LibraryView } => {
  const defaults = { filter: 'todas' as LibraryFilter, sort: 'az' as LibrarySort, view: 'tarjetas' as LibraryView }
  try {
    const parsed = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Record<string, unknown>
    return {
      filter: FILTERS.includes(parsed.filter as LibraryFilter) ? (parsed.filter as LibraryFilter) : defaults.filter,
      sort: ['az', 'za', 'estado', 'recientes'].includes(parsed.sort as string)
        ? (parsed.sort as LibrarySort)
        : defaults.sort,
      view: parsed.view === 'lista' ? 'lista' : defaults.view,
    }
  } catch {
    return defaults
  }
}

type SongLibraryProps = {
  songs: Song[]
  loading: boolean
  error: string | null
  thumbnailsBySongId: Record<number, string>
  stemsBySongId: Map<number, MultitrackStem[]>
  activeSongId: number | null
  getMediaProvider: (url: string | null | undefined) => MediaProvider
  getPlaceholderLabel: (provider: MediaProvider, songName: string) => string
  onOpenPractice: (song: Song) => void
  onEdit: (song: Song) => void
  onDelete: (song: Song) => void
}

const StatusBadges = ({ song }: { song: Song }) => {
  const tags = songTagsOf(song.tags)
  if (!isSongStatus(song.status) && tags.length === 0) return null
  return (
    <div className="music-status-badges">
      {isSongStatus(song.status) ? (
        <span
          className={`music-status-badge music-status-badge--${song.status}`}
          title={SONG_STATUS_DESCRIPTIONS[song.status]}
        >
          {SONG_STATUS_LABELS[song.status]}
        </span>
      ) : null}
      {tags.map((tag) => (
        <span
          key={tag}
          className={`music-status-badge music-status-badge--tag music-status-badge--${tag}`}
          title={SONG_TAG_DESCRIPTIONS[tag]}
        >
          {SONG_TAG_LABELS[tag]}
        </span>
      ))}
    </div>
  )
}

const SongLibrary = ({
  songs,
  loading,
  error,
  thumbnailsBySongId,
  stemsBySongId,
  activeSongId,
  getMediaProvider,
  getPlaceholderLabel,
  onOpenPractice,
  onEdit,
  onDelete,
}: SongLibraryProps) => {
  const [initialPrefs] = useState(readPrefs)
  const [search, setSearchValue] = useState('')
  const [filter, setFilterValue] = useState<LibraryFilter>(initialPrefs.filter)
  const [sort, setSortValue] = useState<LibrarySort>(initialPrefs.sort)
  const [view, setView] = useState<LibraryView>(initialPrefs.view)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  useEffect(() => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ filter, sort, view }))
  }, [filter, sort, view])

  // Al cambiar la búsqueda, el filtro o el orden se vuelve a la primera página.
  const setSearch = (value: string) => {
    setSearchValue(value)
    setVisibleCount(PAGE_SIZE)
  }
  const setFilter = (value: LibraryFilter) => {
    setFilterValue(value)
    setVisibleCount(PAGE_SIZE)
  }
  const setSort = (value: LibrarySort) => {
    setSortValue(value)
    setVisibleCount(PAGE_SIZE)
  }

  const counts = useMemo(
    () =>
      Object.fromEntries(
        FILTERS.map((current) => [current, songs.filter((song) => matchesFilter(song, current)).length])
      ) as Record<LibraryFilter, number>,
    [songs]
  )

  const results = useMemo(() => {
    const query = search
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
    const filtered = songs.filter((song) => {
      if (!matchesFilter(song, filter)) return false
      if (!query) return true
      const text = [
        song.name,
        song.author,
        song.version_artist,
        song.key,
        song.category,
        song.genre,
        song.service_section,
        isSongStatus(song.status) ? SONG_STATUS_LABELS[song.status] : '',
        ...songTagsOf(song.tags).map((tag) => SONG_TAG_LABELS[tag]),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
      return text.includes(query)
    })
    const byName = (a: Song, b: Song) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
    return filtered.sort((a, b) => {
      if (sort === 'za') return byName(b, a)
      if (sort === 'recientes') return b.id - a.id
      if (sort === 'estado') return statusOrder(a) - statusOrder(b) || byName(a, b)
      return byName(a, b)
    })
  }, [songs, search, filter, sort])

  const visible = results.slice(0, visibleCount)
  const hasActiveFilters = filter !== 'todas' || search.trim() !== ''

  const clearFilters = () => {
    setSearch('')
    setFilter('todas')
  }

  const openOnKey = (event: KeyboardEvent, song: Song) => {
    if (event.target !== event.currentTarget) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onOpenPractice(song)
    }
  }

  const renderFilterChip = (current: LibraryFilter) => (
    <button
      key={current}
      type="button"
      className={`music-status-chip music-status-chip--${current} ${filter === current ? 'is-selected' : ''}`}
      aria-pressed={filter === current}
      title={filterDescription(current)}
      onClick={() => setFilter(current)}
    >
      {filterLabel(current)}
      <span className="music-status-chip__count">{counts[current]}</span>
    </button>
  )

  const actions = (song: Song) => (
    <>
      <button
        className="action-button ghost"
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          onEdit(song)
        }}
      >
        Editar
      </button>
      <button
        className="action-button danger"
        type="button"
        aria-label={`Eliminar ${song.name}`}
        onClick={(event) => {
          event.stopPropagation()
          onDelete(song)
        }}
      >
        Eliminar
      </button>
    </>
  )

  return (
    <div className="song-library">
      <div className="song-library__toolbar">
        <label className="song-library__search">
          <span className="visually-hidden">Buscar canción</span>
          <input
            className="input"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar por título, intérprete, tono, categoría o etiqueta"
          />
          {search ? (
            <button
              type="button"
              className="song-library__search-clear"
              aria-label="Limpiar búsqueda"
              onClick={() => setSearch('')}
            >
              ×
            </button>
          ) : null}
        </label>
        <label className="song-library__select">
          <span className="visually-hidden">Ordenar</span>
          <select className="input" value={sort} onChange={(event) => setSort(event.target.value as LibrarySort)}>
            <option value="az">Título A–Z</option>
            <option value="za">Título Z–A</option>
            <option value="estado">Por estado</option>
            <option value="recientes">Agregadas recientemente</option>
          </select>
        </label>
        <div className="song-library__view" role="group" aria-label="Vista">
          {(['tarjetas', 'lista'] as LibraryView[]).map((option) => (
            <button
              key={option}
              type="button"
              className={view === option ? 'is-selected' : ''}
              aria-pressed={view === option}
              onClick={() => setView(option)}
            >
              {option === 'tarjetas' ? 'Tarjetas' : 'Lista'}
            </button>
          ))}
        </div>
      </div>

      <div className="song-library__filters">
        <div className="music-status-filter" role="group" aria-label="Filtrar por estado">
          <span className="song-library__filter-label">Estado</span>
          {renderFilterChip('todas')}
          {SONG_STATUSES.map(renderFilterChip)}
          {counts.sin_estado > 0 ? renderFilterChip('sin_estado') : null}
        </div>
        <div className="music-status-filter" role="group" aria-label="Filtrar por etiqueta">
          <span className="song-library__filter-label">Etiquetas</span>
          {SONG_TAGS.map(renderFilterChip)}
        </div>
      </div>

      <div className="song-library__summary" aria-live="polite">
        <span>
          {loading
            ? 'Cargando canciones...'
            : `${results.length} ${results.length === 1 ? 'canción' : 'canciones'}${
                hasActiveFilters ? ` de ${songs.length}` : ''
              }`}
        </span>
        {hasActiveFilters ? (
          <button type="button" className="song-library__link" onClick={clearFilters}>
            Limpiar filtros
          </button>
        ) : null}
      </div>

      {loading ? (
        <div className="song-library__skeleton" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="song-library__skeleton-card" />
          ))}
        </div>
      ) : error && songs.length === 0 ? (
        <div className="song-library__empty" role="alert">
          <strong>No se pudo cargar la biblioteca</strong>
          <span>{error}</span>
        </div>
      ) : results.length === 0 ? (
        <div className="song-library__empty">
          <strong>{songs.length === 0 ? 'Aún no hay canciones' : 'Ninguna canción coincide'}</strong>
          <span>
            {songs.length === 0
              ? 'Crea la primera canción con el botón "Crear canción".'
              : 'Prueba con otra búsqueda o quita los filtros.'}
          </span>
          {hasActiveFilters ? (
            <button type="button" className="action-button ghost" onClick={clearFilters}>
              Limpiar filtros
            </button>
          ) : null}
        </div>
      ) : view === 'lista' ? (
        <ul className="song-list">
          {visible.map((song) => {
            const provider = getMediaProvider(song.youtube_url)
            const note = directorNote(song)
            return (
              <li
                key={song.id}
                className={`song-list__row ${activeSongId === song.id ? 'is-active' : ''}`}
                tabIndex={0}
                role="button"
                aria-label={`Abrir ensayo de ${song.name}`}
                onClick={() => onOpenPractice(song)}
                onKeyDown={(event) => openOnKey(event, song)}
              >
                <div className="song-list__main">
                  <strong className="song-list__title">{song.name}</strong>
                  <span className="song-list__artist">{artistLine(song)}</span>
                </div>
                <StatusBadges song={song} />
                <div className="song-list__meta">
                  <span title="Tonalidad">{song.key ?? '—'}</span>
                  {song.service_section ? <span>{song.service_section}</span> : null}
                  {note ? (
                    <span className="song-list__note" title={note}>
                      Nota
                    </span>
                  ) : null}
                  <span className={`music-provider-dot music-provider-dot--${provider}`} title={PROVIDER_LABELS[provider]} />
                </div>
                <div className="song-list__actions">{actions(song)}</div>
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="music-library-grid">
          {visible.map((song) => {
            const thumbnail = thumbnailsBySongId[song.id] ?? ''
            const provider = getMediaProvider(song.youtube_url)
            const stems = stemsBySongId.get(song.id) ?? []
            const note = directorNote(song)
            return (
              <article
                key={song.id}
                className={`music-library-card ${activeSongId === song.id ? 'active' : ''}`}
                tabIndex={0}
                role="button"
                aria-label={`Abrir ensayo de ${song.name}`}
                onClick={() => onOpenPractice(song)}
                onKeyDown={(event) => openOnKey(event, song)}
              >
                <div className="music-library-thumb-wrap">
                  {thumbnail ? (
                    <img
                      src={thumbnail}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="music-library-thumb"
                    />
                  ) : (
                    <div
                      className={`music-library-thumb music-library-thumb--placeholder music-library-thumb--placeholder--${provider}`}
                    >
                      <strong>{getPlaceholderLabel(provider, song.name)}</strong>
                    </div>
                  )}
                  <span className={`music-provider-badge music-provider-badge--${provider} music-library-thumb-badge`}>
                    {PROVIDER_LABELS[provider]}
                  </span>
                </div>

                <div className="music-library-meta">
                  <StatusBadges song={song} />
                  <h4 className="music-library-title">{song.name}</h4>
                  <p className="music-library-artist">{artistLine(song)}</p>
                  <dl className="music-library-facts">
                    <div>
                      <dt>Tono</dt>
                      <dd>{song.key ?? '—'}</dd>
                    </div>
                    <div>
                      <dt>BPM</dt>
                      <dd>{song.bpm ?? '—'}</dd>
                    </div>
                    <div>
                      <dt>Multipista</dt>
                      <dd>{stems.length > 0 ? `${stems.length} ${stems.length === 1 ? 'pista' : 'pistas'}` : 'No'}</dd>
                    </div>
                  </dl>
                  {song.category || song.service_section ? (
                    <p className="music-library-context">
                      {[song.category, song.service_section].filter(Boolean).join(' · ')}
                    </p>
                  ) : null}
                  {note ? (
                    <p className="music-library-note" title={note}>
                      <strong>Nota para directores:</strong> {note}
                    </p>
                  ) : null}
                </div>

                <div className="music-library-actions">{actions(song)}</div>
              </article>
            )
          })}
        </div>
      )}

      {!loading && results.length > visible.length ? (
        <div className="song-library__more">
          <button
            type="button"
            className="action-button ghost"
            onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
          >
            Mostrar más ({results.length - visible.length} restantes)
          </button>
        </div>
      ) : null}
    </div>
  )
}

export default SongLibrary
