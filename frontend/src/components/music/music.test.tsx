import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useApiData } from '../../hooks/useApiData'
import type { RepertoireSong, Song } from '../../types'
import { startDialogFocus } from '../../utils/dialogFocus'
import { getMediaEmbedUrl, getMediaProvider, normalizeMediaUrl } from '../../utils/media'
import type { RehearsalCard } from '../../utils/rehearsals'
import LyricsView from './LyricsView'
import SetlistPanel from './SetlistPanel'
import WorshipOverview from './WorshipOverview'

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const card = (eventId: number, date: string, songsCount = 0) =>
  ({
    schedule: { id: eventId * 10, event_id: eventId, tipo: 'Alabanza y Adoración' },
    event: undefined,
    repertoire: { id: eventId * 100, event_id: eventId },
    songsCount,
    eventName: `Culto ${eventId}`,
    date,
    startTime: '09:00',
    endTime: '09:40',
  }) as unknown as RehearsalCard

const SONGS = [
  { id: 1, name: 'Digno', status: 'activa' },
  { id: 2, name: 'Océanos', status: 'activa' },
] as unknown as Song[]
const source = <T,>(data: T) => ({ data, loading: false, loaded: true, error: null, refresh: vi.fn() })

describe('General de músicos', () => {
  it('muestra los próximos cultos y abre su setlist', async () => {
    const onOpenEvent = vi.fn()
    const next = card(2, '2026-12-27')
    const past = card(1, '2026-12-20', 3)
    render(
      <WorshipOverview
        loading={false}
        rehearsalCards={[past, next]}
        upcomingRehearsalCards={[next]}
        pastRehearsalCards={[past]}
        selectedRehearsal={next}
        todayKey="2026-12-24"
        onOpenEvent={onOpenEvent}
      />
    )
    expect(screen.queryByText('3 canciones en el setlist')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Armar setlist' }))
    expect(onOpenEvent).toHaveBeenCalledWith(2, 'setlist')
    await userEvent.click(screen.getByRole('button', { name: /Ver todos/ }))
    expect(screen.getByText('3 canciones en el setlist')).toBeTruthy()
  })
})

describe('Setlist', () => {
  it('sube y baja canciones con botones (en el celular no se puede arrastrar)', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => json({}))
    vi.stubGlobal('fetch', fetchMock)
    const selected = card(2, '2026-12-27')
    const onOrderChange = vi.fn()
    const row = (id: number, name: string) => ({ id, songId: id, order: id, name, key: 'G', bpm: 70, pdf: '', mediaUrl: '', lyrics: '' })
    render(
      <SetlistPanel
        rehearsalCards={[selected]}
        upcomingRehearsalCards={[selected]}
        pastRehearsalCards={[]}
        selectedRehearsal={selected}
        setlistEditorItems={[row(1, 'Digno'), row(2, 'Océanos')]}
        songs={source(SONGS)}
        songsById={new Map(SONGS.map((song) => [song.id, song]))}
        repertoireSongs={source([] as RepertoireSong[])}
        todayKey="2026-12-24"
        onSelectEvent={vi.fn()}
        onOrderChange={onOrderChange}
        onStatus={vi.fn()}
      />
    )
    expect((screen.getByRole('button', { name: 'Subir Digno' }) as HTMLButtonElement).disabled).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Bajar Digno' }))
    expect(onOrderChange).toHaveBeenCalledWith([2, 1])
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ repertoire_id: 200, ordered_item_ids: [2, 1] })
  })

  it('elige una canción de un repertorio reciente y la agrega al culto', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => json({ id: 9 }))
    vi.stubGlobal('fetch', fetchMock)
    const selected = card(2, '2026-12-27')
    const past = card(1, '2026-12-20', 1)
    const items = source([{ id: 5, repertoire_id: 100, song_id: 2, orden: 1 }] as unknown as RepertoireSong[])
    render(
      <SetlistPanel
        rehearsalCards={[past, selected]}
        upcomingRehearsalCards={[selected]}
        pastRehearsalCards={[past]}
        selectedRehearsal={selected}
        setlistEditorItems={[]}
        songs={source(SONGS)}
        songsById={new Map(SONGS.map((song) => [song.id, song]))}
        repertoireSongs={items}
        todayKey="2026-12-24"
        onSelectEvent={vi.fn()}
        onOrderChange={vi.fn()}
        onStatus={vi.fn()}
      />
    )
    await userEvent.click(screen.getByRole('button', { name: /^Océanos/ }))
    expect(screen.getByText(/Se cantó en 1 de los últimos 1/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Agregar canción' }))
    await waitFor(() => expect(items.refresh).toHaveBeenCalled())
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ repertoire_id: 200, song_id: 2 })
  })
})

describe('Letra y enlaces', () => {
  it('separa títulos y párrafos', () => {
    render(<LyricsView markdown={'# Coro\n\nSanto\nSanto'} />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Coro')
    expect(screen.getAllByText('Santo')).toHaveLength(2)
  })

  it('reconoce el servicio y rechaza lo que no lo es', () => {
    expect(getMediaProvider('https://open.spotify.com/track/abc')).toBe('spotify')
    expect(getMediaEmbedUrl('https://youtu.be/dQw4w9WgXcQ')).toContain('/embed/dQw4w9WgXcQ')
    expect(normalizeMediaUrl('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    expect(normalizeMediaUrl('https://ejemplo.org/video')).toBeNull()
  })
})

describe('useApiData', () => {
  const Probe = ({ on }: { on: boolean }) => {
    const { data, loaded } = useApiData<string[]>('/api/prueba', [], on)
    return <p>{loaded ? data.join() : 'sin datos'}</p>
  }

  it('no pide nada hasta que la sección se abre y conserva los datos al salir', async () => {
    const fetchMock = vi.fn(async () => json(['a', 'b']))
    vi.stubGlobal('fetch', fetchMock)
    const { rerender } = render(<Probe on={false} />)
    expect(fetchMock).not.toHaveBeenCalled()
    rerender(<Probe on />)
    expect(await screen.findByText('a,b')).toBeTruthy()
    rerender(<Probe on={false} />)
    expect(screen.getByText('a,b')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('Escape en las ventanas', () => {
  it('cierra solo la de encima', async () => {
    const stop = startDialogFocus()
    const below = vi.fn()
    const top = vi.fn()
    render(
      <>
        <div aria-modal="true"><button data-dialog-close onClick={below}>Cerrar A</button></div>
        <div aria-modal="true"><button data-dialog-close onClick={top}>Cerrar B</button></div>
      </>
    )
    await userEvent.keyboard('{Escape}')
    expect(top).toHaveBeenCalledTimes(1)
    expect(below).not.toHaveBeenCalled()
    stop()
  })
})
