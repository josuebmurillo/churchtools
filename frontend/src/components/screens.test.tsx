import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AnnouncementsPanel from './AnnouncementsPanel'
import ConfirmHost from './ConfirmHost'
import PersonForm from './PersonForm'
import RehearsalNotes from './RehearsalNotes'

type Call = { url: string; method: string; body: Record<string, unknown> | null }

/** Servidor simulado: responde lo que diga `answer` y guarda lo que se pidió. */
const mockServer = (answer: (call: Call) => { status?: number; body: unknown }) => {
  const calls: Call[] = []
  vi.stubGlobal('fetch', async (url: string, options: RequestInit = {}) => {
    const call = {
      url: String(url),
      method: options.method ?? 'GET',
      body: options.body ? (JSON.parse(String(options.body)) as Record<string, unknown>) : null,
    }
    calls.push(call)
    const { status = 200, body } = answer(call)
    return new Response(JSON.stringify(body), { status })
  })
  return calls
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
})

describe('PersonForm', () => {
  it('al editar envía la ficha completa y vacía como null lo borrado', async () => {
    const calls = mockServer(() => ({ body: {} }))
    const onSaved = vi.fn()
    render(
      <PersonForm
        person={{ id: 7, name: 'Ana', phone: '8888', email: 'ana@example.org', status: 'Consolidada', gender: 'femenino' }}
        onSaved={onSaved}
        onClose={() => {}}
      />
    )
    await userEvent.clear(screen.getByLabelText('Teléfono'))
    await userEvent.type(screen.getByLabelText('Nombre completo'), ' Solís')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(calls[0].method).toBe('PUT')
    expect(calls[0].url).toMatch(/\/people\/people\/7$/)
    // Un estado que no está en la lista se conserva.
    expect(calls[0].body).toMatchObject({ name: 'Ana Solís', phone: null, status: 'Consolidada', birth_date: null })
  })
})

describe('AnnouncementsPanel', () => {
  it('publica para un equipo y borra solo después de confirmar', async () => {
    const calls = mockServer((call) => ({
      body: call.method === 'GET' ? [{ id: 3, title: 'Vigilia', content: 'Viernes', audience: 'all' }] : {},
    }))
    render(
      <>
        <AnnouncementsPanel ministries={[]} teams={[{ id: 9, name: 'Sonido' }]} />
        <ConfirmHost />
      </>
    )
    await screen.findByText('Vigilia')
    await userEvent.click(screen.getByRole('button', { name: '+ Nuevo comunicado' }))
    await userEvent.type(screen.getByLabelText('Título'), 'Ensayo')
    await userEvent.type(screen.getByLabelText('Mensaje'), 'A las 6')
    await userEvent.selectOptions(screen.getByLabelText('Para'), 'team')
    await userEvent.selectOptions(screen.getByLabelText('Equipo'), '9')
    await userEvent.click(screen.getByRole('button', { name: 'Publicar' }))
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true))
    expect(calls.find((call) => call.method === 'POST')?.body).toMatchObject({ audience: 'team', team_id: 9, ministry_id: null })

    await userEvent.click(screen.getByRole('button', { name: 'Borrar' }))
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false)
    const dialog = await screen.findByRole('alertdialog')
    await userEvent.click([...dialog.querySelectorAll('button')].find((button) => button.textContent === 'Borrar')!)
    await waitFor(() => expect(calls.some((call) => call.method === 'DELETE')).toBe(true))
  })
})

describe('RehearsalNotes', () => {
  it('guarda al salir del campo', async () => {
    const calls = mockServer(() => ({ body: {} }))
    render(<RehearsalNotes repertoireId={4} notes="Entrada suave" onSaved={() => {}} />)
    await userEvent.type(screen.getByLabelText(/Notas de ensayo/), '. Corte')
    await userEvent.tab()
    await screen.findByText('Guardado para todo el equipo.')
    expect(calls).toHaveLength(1)
    expect(calls[0].body).toEqual({ notes: 'Entrada suave. Corte', previous: 'Entrada suave' })
  })

  it('si dos escriben a la vez no se pierde ningún texto', async () => {
    let team = 'Nota de Luis'
    const calls = mockServer((call) => {
      if (call.method === 'GET') return { body: [{ id: 4, event_id: 1, notes: team }] }
      if (call.body?.previous !== team) return { status: 409, body: { detail: 'Alguien más cambió estas notas.' } }
      team = String(call.body?.notes)
      return { body: {} }
    })
    render(<RehearsalNotes repertoireId={4} notes="" onSaved={() => {}} />)
    await userEvent.type(screen.getByLabelText(/Notas de ensayo/), 'Mi nota')
    await userEvent.tab()
    await userEvent.click(await screen.findByRole('button', { name: 'Juntar los dos textos' }))
    await screen.findByText('Guardado para todo el equipo.')
    expect(team).toBe('Nota de Luis\n\nMi nota')
    expect(calls.length).toBe(3)
  })

  it('ofrece compartir las notas que estaban solo en este equipo', async () => {
    localStorage.setItem('music_rehearsal_notes_v1', JSON.stringify({ 4: 'Vieja', 5: 'Otra' }))
    const calls = mockServer(() => ({ body: {} }))
    render(<RehearsalNotes repertoireId={4} notes="" onSaved={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Compartirlas' }))
    await waitFor(() => expect(calls[0]?.body).toEqual({ notes: 'Vieja', previous: '' }))
    expect(JSON.parse(localStorage.getItem('music_rehearsal_notes_v1') ?? '')).toEqual({ 5: 'Otra' })
  })
})
