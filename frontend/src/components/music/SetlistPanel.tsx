import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react'
import type { DataState } from '../../hooks/useApiData'
import { buildUrl, fetchJson, postJson } from '../../services/api'
import type { RepertoireSong, Song } from '../../types'
import { formatShortDate } from '../../utils/calendar'
import {
  eventDateKey,
  recentRepertoiresBefore,
  songRecencyOf,
  type RehearsalCard,
  type SetlistEditorItem,
} from '../../utils/rehearsals'
import { SONG_STATUS_LABELS, isSongStatus, type SongStatus } from '../../utils/songStatus'
import Panel from '../Panel'
import SearchSelect, { type SearchOption } from '../SearchSelect'

type SetlistPanelProps = {
  rehearsalCards: RehearsalCard[]
  upcomingRehearsalCards: RehearsalCard[]
  pastRehearsalCards: RehearsalCard[]
  selectedRehearsal: RehearsalCard | null
  /** Canciones del culto elegido, en el orden en que se ven. */
  setlistEditorItems: SetlistEditorItem[]
  songs: DataState<Song[]>
  songsById: Map<number, Song>
  repertoireSongs: DataState<RepertoireSong[]>
  todayKey: string
  onSelectEvent: (eventId: number) => void
  /** Orden provisional mientras se guarda; null vuelve al del servidor. */
  onOrderChange: (orderedItemIds: number[] | null) => void
  onStatus: (message: string | null) => void
}

/** Armar el setlist de un culto: agregar, quitar y reordenar canciones, con los últimos repertorios a mano. */
const SetlistPanel = ({
  rehearsalCards,
  upcomingRehearsalCards,
  pastRehearsalCards,
  selectedRehearsal,
  setlistEditorItems,
  songs,
  songsById,
  repertoireSongs,
  todayKey,
  onSelectEvent,
  onOrderChange,
  onStatus,
}: SetlistPanelProps) => {
  const [setlistForm, setSetlistForm] = useState({ song_id: '', tonalidad_override: '', bpm_override: '' })
  const [draggingSetlistItemId, setDraggingSetlistItemId] = useState<number | null>(null)
  const [dragOverSetlistItemId, setDragOverSetlistItemId] = useState<number | null>(null)
  const [isDragOverSetlistEnd, setIsDragOverSetlistEnd] = useState(false)
  const [savingSetlistOrder, setSavingSetlistOrder] = useState(false)
  const setlistItemRefs = useRef<Record<number, HTMLElement | null>>({})
  const previousSetlistPositionsRef = useRef<Record<number, number>>({})
  const selectedRepertoire = selectedRehearsal?.repertoire ?? null

  // Los 4 repertorios anteriores al culto que se está armando (no a hoy).
  const referenceKey = selectedRehearsal ? eventDateKey(selectedRehearsal) || todayKey : todayKey
  const selectedEventId = selectedRehearsal?.schedule.event_id
  const recentRepertoires = useMemo(
    () => recentRepertoiresBefore(rehearsalCards, repertoireSongs.data, songsById, referenceKey, selectedEventId),
    [rehearsalCards, repertoireSongs.data, songsById, referenceKey, selectedEventId]
  )
  const songRecency = useMemo(() => songRecencyOf(recentRepertoires), [recentRepertoires])

  // Selector de canciones del setlist: agrupado por estado (activas primero) y sin las que ya están.
  const setlistSongOptionGroups = useMemo(() => {
    const inSetlist = new Set(setlistEditorItems.map((item) => item.songId))
    const order: Array<SongStatus | ''> = ['activa', 'en_implementacion', 'en_pausa', 'legado', 'archivada', '']
    const groups = new Map<SongStatus | '', Song[]>(order.map((status) => [status, []]))
    songs.data.forEach((song) => {
      if (inSetlist.has(song.id)) return
      const status = isSongStatus(song.status) ? song.status : ''
      groups.get(status)?.push(song)
    })
    return order
      .map((status) => ({
        status,
        label: status ? SONG_STATUS_LABELS[status] : 'Sin estado',
        songs: (groups.get(status) ?? []).sort((a, b) => a.name.localeCompare(b.name, 'es')),
      }))
      .filter((group) => group.songs.length > 0)
  }, [songs.data, setlistEditorItems])

  const setlistSongOptions = useMemo<SearchOption[]>(
    () =>
      setlistSongOptionGroups.flatMap((group) =>
        group.songs.map((song) => {
          const recency = songRecency.get(song.id)
          return {
            value: String(song.id),
            label: song.name,
            hint: [song.key, song.version_artist || song.author, recency ? `↻ ${recency.times} de ${recentRepertoires.length}` : '']
              .filter(Boolean)
              .join(' · '),
            group: group.label,
          }
        })
      ),
    [setlistSongOptionGroups, songRecency, recentRepertoires.length]
  )

  const setSetlistItemRef = (itemId: number, element: HTMLElement | null) => {
    setlistItemRefs.current[itemId] = element
  }

  useLayoutEffect(() => {
    const currentPositions: Record<number, number> = {}
    setlistEditorItems.forEach((item) => {
      const element = setlistItemRefs.current[item.id]
      if (!element) return
      currentPositions[item.id] = element.getBoundingClientRect().top
    })

    const previousPositions = previousSetlistPositionsRef.current
    setlistEditorItems.forEach((item) => {
      const element = setlistItemRefs.current[item.id]
      if (!element) return
      if (draggingSetlistItemId === item.id) return

      const previousTop = previousPositions[item.id]
      const currentTop = currentPositions[item.id]
      if (previousTop === undefined || currentTop === undefined) return

      const deltaY = previousTop - currentTop
      if (Math.abs(deltaY) < 1) return

      element.style.transition = 'none'
      element.style.transform = `translateY(${deltaY}px)`

      requestAnimationFrame(() => {
        element.style.transition = 'transform 220ms ease'
        element.style.transform = 'translateY(0)'
      })
    })

    previousSetlistPositionsRef.current = currentPositions
  }, [setlistEditorItems, draggingSetlistItemId])

  useEffect(() => {
    setDraggingSetlistItemId(null)
    setDragOverSetlistItemId(null)
    setIsDragOverSetlistEnd(false)
    setlistItemRefs.current = {}
    previousSetlistPositionsRef.current = {}
  }, [selectedRepertoire?.id])

  const handleAddRepertoireSong = async (event: FormEvent) => {
    event.preventDefault()
    onStatus(null)
    if (!selectedRepertoire) {
      onStatus('Selecciona un ensayo con repertorio para agregar canciones')
      return
    }
    try {
      const payload = {
        repertoire_id: selectedRepertoire.id,
        song_id: Number(setlistForm.song_id),
        tonalidad_override: setlistForm.tonalidad_override || null,
        bpm_override: setlistForm.bpm_override ? Number(setlistForm.bpm_override) : null,
      }
      await postJson(buildUrl('music', '/repertoire-songs'), payload)
      setSetlistForm({ song_id: '', tonalidad_override: '', bpm_override: '' })
      repertoireSongs.refresh()
      onStatus('Canción agregada al setlist')
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Error agregando canción')
    }
  }

  const handleDeleteRepertoireSong = async (itemId: number) => {
    onStatus(null)
    try {
      await fetchJson(buildUrl('music', `/repertoire-songs/${itemId}`), { method: 'DELETE' })
      repertoireSongs.refresh()
      onStatus('Ítem eliminado del repertorio')
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Error eliminando ítem')
    }
  }

  const persistRepertoireOrder = async (orderedItemIds: number[]) => {
    if (!selectedRepertoire) return
    onOrderChange(orderedItemIds)
    setSavingSetlistOrder(true)
    try {
      await fetchJson(buildUrl('music', `/repertoires/${selectedRepertoire.id}/repertoire-songs/reorder`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repertoire_id: selectedRepertoire.id,
          ordered_item_ids: orderedItemIds,
        }),
      })
      repertoireSongs.refresh()
      onStatus('Orden del setlist actualizado')
    } catch (err) {
      onOrderChange(null)
      onStatus(err instanceof Error ? err.message : 'Error reordenando setlist')
    } finally {
      setSavingSetlistOrder(false)
    }
  }

  const handleDragStartSetlistItem = (event: DragEvent<HTMLElement>, itemId: number) => {
    setDraggingSetlistItemId(itemId)
    setDragOverSetlistItemId(itemId)
    setIsDragOverSetlistEnd(false)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', String(itemId))
  }

  const handleDragOverSetlistItem = (event: DragEvent<HTMLElement>, itemId: number) => {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setIsDragOverSetlistEnd(false)
    if (dragOverSetlistItemId !== itemId) {
      setDragOverSetlistItemId(itemId)
    }
  }

  const getDraggedItemId = (event: DragEvent<HTMLElement>) => {
    const sourceRaw = event.dataTransfer.getData('text/plain')
    const sourceItemId = Number(sourceRaw)
    if (Number.isFinite(sourceItemId) && sourceItemId > 0) return sourceItemId
    return draggingSetlistItemId
  }

  const buildReorderedIds = (sourceItemId: number, targetIndex: number) => {
    const currentOrder = setlistEditorItems.map((item) => item.id)
    const sourceIndex = currentOrder.indexOf(sourceItemId)
    if (sourceIndex < 0 || sourceIndex === targetIndex) return null

    const nextOrder = [...currentOrder]
    const [moved] = nextOrder.splice(sourceIndex, 1)
    nextOrder.splice(targetIndex, 0, moved)
    return nextOrder
  }

  const handleDropSetlistItem = async (event: DragEvent<HTMLElement>, targetItemId: number) => {
    event.preventDefault()
    const draggedItemId = getDraggedItemId(event)

    setDragOverSetlistItemId(null)
    setDraggingSetlistItemId(null)
    setIsDragOverSetlistEnd(false)

    if (!draggedItemId || draggedItemId === targetItemId) return

    const targetIndex = setlistEditorItems.findIndex((item) => item.id === targetItemId)
    if (targetIndex < 0) return

    const nextOrder = buildReorderedIds(draggedItemId, targetIndex)
    if (!nextOrder) return

    await persistRepertoireOrder(nextOrder)
  }

  // En pantallas táctiles no se puede arrastrar: subir y bajar hacen lo mismo.
  const moveItem = (itemId: number, targetIndex: number) => {
    const nextOrder = buildReorderedIds(itemId, targetIndex)
    if (nextOrder) void persistRepertoireOrder(nextOrder)
  }

  const handleDragOverSetlistEnd = (event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDragOverSetlistItemId(null)
    setIsDragOverSetlistEnd(true)
  }

  const handleDropSetlistEnd = async (event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    const draggedItemId = getDraggedItemId(event)

    setDragOverSetlistItemId(null)
    setDraggingSetlistItemId(null)
    setIsDragOverSetlistEnd(false)

    if (!draggedItemId) return

    const targetIndex = Math.max(0, setlistEditorItems.length - 1)
    const nextOrder = buildReorderedIds(draggedItemId, targetIndex)
    if (!nextOrder) return

    await persistRepertoireOrder(nextOrder)
  }

  const handleDragEndSetlistItem = () => {
    setDraggingSetlistItemId(null)
    setDragOverSetlistItemId(null)
    setIsDragOverSetlistEnd(false)
  }

  const handleNormalizeCurrentSetlist = async () => {
    if (!selectedRepertoire) return
    onStatus(null)
    try {
      await fetchJson(buildUrl('music', '/repertoire-songs/normalize'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repertoire_id: selectedRepertoire.id }),
      })
      repertoireSongs.refresh()
      onStatus('Setlist normalizado en orden consecutivo')
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Error normalizando setlist')
    }
  }

  return (
    <Panel
      title={selectedRehearsal ? `Setlist · ${selectedRehearsal.eventName}` : 'Setlist'}
      subtitle="Gestiona el setlist desde este panel y elige aquí mismo el culto o evento."
      className="module-panel--full"
    >
      <label className="field music-setlist-event-picker">
        Culto / Evento a editar
        <select
          className="input"
          value={selectedRehearsal ? String(selectedRehearsal.schedule.event_id) : ''}
          onChange={(event) => {
            onSelectEvent(Number(event.target.value))
          }}
          disabled={rehearsalCards.length === 0}
        >
          {rehearsalCards.length === 0 ? (
            <option value="">Sin eventos disponibles</option>
          ) : (
            <>
              {upcomingRehearsalCards.length > 0 && (
                <optgroup label="Próximos">
                  {upcomingRehearsalCards.map((item) => (
                    <option key={`setlist-event-${item.schedule.id}`} value={item.schedule.event_id}>
                      {formatShortDate(eventDateKey(item))} · {item.eventName} · {item.startTime}
                    </option>
                  ))}
                </optgroup>
              )}
              {pastRehearsalCards.length > 0 && (
                <optgroup label="Anteriores">
                  {pastRehearsalCards.map((item) => (
                    <option key={`setlist-event-${item.schedule.id}`} value={item.schedule.event_id}>
                      {formatShortDate(eventDateKey(item))} · {item.eventName} · {item.startTime}
                    </option>
                  ))}
                </optgroup>
              )}
            </>
          )}
        </select>
      </label>


      {!selectedRehearsal ? (
        <div className="table-row loading">Selecciona un culto/evento para editar su setlist.</div>
      ) : !selectedRepertoire ? (
        <div className="table-row loading">Este culto aún no tiene repertorio creado.</div>
      ) : (
        <div className="music-setlist-layout">
          <div className="music-setlist-add">
            <h4>Agregar canción al setlist</h4>
            <form className="form" onSubmit={handleAddRepertoireSong}>
              <SearchSelect
                label="Canción"
                options={setlistSongOptions}
                value={setlistForm.song_id}
                onChange={(songId) => setSetlistForm({ ...setlistForm, song_id: songId })}
                placeholder="Escribe el título o el intérprete"
                required
              />
              {setlistForm.song_id && (() => {
                const recency = songRecency.get(Number(setlistForm.song_id))
                return recency ? (
                  <p className="setlist-recency-hint setlist-recency-hint--repeat" role="status">
                    Se cantó en {recency.times} de los últimos {recentRepertoires.length} cultos. La última vez:{' '}
                    {formatShortDate(recency.lastDate)} ({recency.lastEvent}).
                  </p>
                ) : recentRepertoires.length > 0 ? (
                  <p className="setlist-recency-hint" role="status">
                    No se cantó en los últimos {recentRepertoires.length} cultos.
                  </p>
                ) : null
              })()}
              <label className="field">
                Tonalidad (opcional)
                <input
                  className="input"
                  value={setlistForm.tonalidad_override}
                  onChange={(event) =>
                    setSetlistForm({ ...setlistForm, tonalidad_override: event.target.value })
                  }
                />
              </label>
              <label className="field">
                BPM (opcional)
                <input
                  className="input"
                  value={setlistForm.bpm_override}
                  onChange={(event) =>
                    setSetlistForm({ ...setlistForm, bpm_override: event.target.value })
                  }
                />
              </label>
              <button className="primary" type="submit" disabled={!setlistForm.song_id}>
                Agregar canción
              </button>
            </form>

            <section className="setlist-recent" aria-label="Últimos repertorios antes de este culto">
              <h4>
                Últimos {recentRepertoires.length || 4} repertorios
                <span> antes del {formatShortDate(referenceKey)}</span>
              </h4>
              {recentRepertoires.length === 0 ? (
                <p className="demo-meta">No hay cultos anteriores con setlist.</p>
              ) : (
                <>
                  <p className="demo-meta">
                    Toca una canción para elegirla. <span className="setlist-recent__legend is-in-setlist">✓ ya está</span> en este setlist.
                  </p>
                  <ol className="setlist-recent__list">
                    {recentRepertoires.map((repertoire) => (
                      <li key={`setlist-recent-${repertoire.id}`} className="setlist-recent__item">
                        <div className="setlist-recent__head">
                          <strong>{formatShortDate(repertoire.date)}</strong>
                          <span>{repertoire.eventName}</span>
                        </div>
                        <div className="setlist-recent__songs">
                          {repertoire.songs.map((song, index) => {
                            const inSetlist = setlistEditorItems.some((item) => item.songId === song.id)
                            const isSelected = setlistForm.song_id === String(song.id)
                            const times = songRecency.get(song.id)?.times ?? 1
                            return (
                              <button
                                key={`setlist-recent-${repertoire.id}-${index}`}
                                type="button"
                                className={`setlist-recent__song ${inSetlist ? 'is-in-setlist' : ''} ${isSelected ? 'is-selected' : ''} ${times > 1 ? 'is-repeated' : ''}`}
                                disabled={inSetlist}
                                aria-label={`${song.name}${times > 1 ? `, cantada en ${times} de los últimos ${recentRepertoires.length}` : ''}${inSetlist ? ', ya está en este setlist' : ''}`}
                                onClick={() => setSetlistForm({ ...setlistForm, song_id: String(song.id) })}
                                title={
                                  inSetlist
                                    ? 'Ya está en este setlist'
                                    : times > 1
                                      ? `Se cantó en ${times} de los últimos ${recentRepertoires.length} cultos`
                                      : 'Elegir esta canción'
                                }
                              >
                                {inSetlist ? '✓ ' : ''}
                                {song.name}
                                {times > 1 && <span className="setlist-recent__times">×{times}</span>}
                              </button>
                            )
                          })}
                        </div>
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </section>
          </div>

          <div className="music-setlist-table">
            <div className="music-setlist-table-header">
              <p>Ordena las canciones con ↑ ↓ o arrastrándolas.</p>
              <button
                className="action-button ghost"
                type="button"
                onClick={handleNormalizeCurrentSetlist}
                disabled={!selectedRepertoire || setlistEditorItems.length === 0 || savingSetlistOrder}
              >
                Normalizar orden
              </button>
            </div>

            {repertoireSongs.loading ? (
              <div className="table-row loading">Cargando setlist...</div>
            ) : setlistEditorItems.length === 0 ? (
              <div className="table-row loading">Este setlist todavía no tiene canciones</div>
            ) : (
              <div className="music-setlist-dnd" role="list" aria-label="Canciones del setlist">
                {setlistEditorItems.map((item, index) => {
                  const isDragging = draggingSetlistItemId === item.id
                  const isDropTarget =
                    dragOverSetlistItemId === item.id &&
                    draggingSetlistItemId !== null &&
                    draggingSetlistItemId !== item.id
                  return (
                    <article
                      key={`setlist-item-${item.id}`}
                      role="listitem"
                      ref={(element) => setSetlistItemRef(item.id, element)}
                      className={`music-setlist-item ${isDragging ? 'is-dragging' : ''} ${isDropTarget ? 'is-drop-target' : ''}`}
                      onDragOver={(event) => handleDragOverSetlistItem(event, item.id)}
                      onDrop={(event) => {
                        void handleDropSetlistItem(event, item.id)
                      }}
                    >
                      <div className="music-setlist-item-order">{index + 1}</div>
                      <span
                        className="music-setlist-drag-handle"
                        aria-hidden="true"
                        title="Arrastra para reordenar"
                        draggable={!savingSetlistOrder}
                        onDragStart={(event) => handleDragStartSetlistItem(event, item.id)}
                        onDragEnd={handleDragEndSetlistItem}
                      >
                        ⋮⋮
                      </span>
                      <div className="music-setlist-item-main">
                        <strong>{item.name}</strong>
                        <span>Tonalidad: {item.key} · BPM: {item.bpm}</span>
                      </div>
                      <div className="music-setlist-item-actions">
                      <button
                        className="action-button ghost"
                        type="button"
                        aria-label={`Subir ${item.name}`}
                        disabled={index === 0 || savingSetlistOrder}
                        onClick={() => moveItem(item.id, index - 1)}
                      >
                        ↑
                      </button>
                      <button
                        className="action-button ghost"
                        type="button"
                        aria-label={`Bajar ${item.name}`}
                        disabled={index === setlistEditorItems.length - 1 || savingSetlistOrder}
                        onClick={() => moveItem(item.id, index + 1)}
                      >
                        ↓
                      </button>
                        {item.pdf ? (
                          <button
                            className="action-button ghost music-link-button"
                            type="button"
                            onClick={() => window.open(item.pdf, '_blank', 'noopener,noreferrer')}
                          >
                            Abrir PDF
                          </button>
                        ) : (
                          <span className="muted">Sin PDF</span>
                        )}
                        <button
                          className="action-button danger"
                          type="button"
                          onClick={() => handleDeleteRepertoireSong(item.id)}
                        >
                          Quitar
                        </button>
                      </div>
                    </article>
                  )
                })}
                <div
                  className={`music-setlist-drop-end ${isDragOverSetlistEnd ? 'is-active' : ''}`}
                  onDragOver={handleDragOverSetlistEnd}
                  onDrop={(event) => {
                    void handleDropSetlistEnd(event)
                  }}
                >
                  Soltar aquí para mover al final
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Panel>
  )
}

export default SetlistPanel
