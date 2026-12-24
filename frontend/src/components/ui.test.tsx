import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSectionHash } from '../hooks/useSectionHash'
import { confirmAction } from '../utils/confirm'
import { startDialogFocus } from '../utils/dialogFocus'
import ConfirmHost from './ConfirmHost'
import FormDialog from './FormDialog'
import GenericTable from './GenericTable'
import SearchSelect from './SearchSelect'

afterEach(cleanup)

const PEOPLE = [
  { value: '1', label: 'José Ramírez', hint: 'jose@example.org' },
  { value: '2', label: 'Ana María Solís' },
  { value: '3', label: 'Mariana Vega' },
]

const Picker = ({ onChange }: { onChange: (value: string) => void }) => {
  const [value, setValue] = useState('')
  return (
    <SearchSelect
      label="Persona"
      options={PEOPLE}
      value={value}
      onChange={(next) => {
        setValue(next)
        onChange(next)
      }}
      required
    />
  )
}

describe('SearchSelect', () => {
  it('encuentra sin tildes y elige con el teclado', async () => {
    const onChange = vi.fn()
    render(<Picker onChange={onChange} />)
    const input = screen.getByLabelText('Persona') as HTMLInputElement
    await userEvent.type(input, 'jose')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    await userEvent.keyboard('{Enter}')
    expect(onChange).toHaveBeenCalledWith('1')
    expect(input.value).toBe('José Ramírez')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('muestra primero lo que empieza igual y se elige con un clic', async () => {
    const onChange = vi.fn()
    render(<Picker onChange={onChange} />)
    await userEvent.type(screen.getByLabelText('Persona'), 'maria')
    const options = screen.getAllByRole('option')
    expect(options[0].textContent).toContain('Mariana Vega')
    await userEvent.click(options[1])
    expect(onChange).toHaveBeenCalledWith('2')
  })

  it('si se escribe algo y no se elige, no cambia el valor', async () => {
    const onChange = vi.fn()
    render(<Picker onChange={onChange} />)
    const input = screen.getByLabelText('Persona') as HTMLInputElement
    await userEvent.type(input, 'xyz')
    screen.getByText('Sin coincidencias')
    await userEvent.tab()
    expect(onChange).not.toHaveBeenCalled()
    expect(input.value).toBe('')
    expect(input.checkValidity()).toBe(false)
  })
})

describe('confirmAction', () => {
  it('responde según el botón y Escape cancela', async () => {
    render(<ConfirmHost />)
    let answer = confirmAction('¿Borrar?', 'Borrar')
    await userEvent.click(await screen.findByRole('button', { name: 'Borrar' }))
    expect(await answer).toBe(true)
    answer = confirmAction('¿Borrar?')
    await screen.findByRole('alertdialog')
    await userEvent.keyboard('{Escape}')
    expect(await answer).toBe(false)
  })
})

describe('foco en ventanas', () => {
  let stop: () => void
  beforeEach(() => {
    stop = startDialogFocus()
  })
  afterEach(() => stop())

  const Page = () => {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button onClick={() => setOpen(true)}>Abrir</button>
        {open && (
          <FormDialog title="Prueba" onClose={() => setOpen(false)}>
            <input aria-label="Nombre" />
            <button>Guardar</button>
          </FormDialog>
        )}
      </>
    )
  }

  it('entra al campo, no se escapa con Tab y vuelve al botón al cerrar', async () => {
    render(<Page />)
    const opener = screen.getByText('Abrir')
    await userEvent.click(opener)
    const field = await screen.findByLabelText('Nombre')
    await waitFor(() => expect(document.activeElement).toBe(field))
    await userEvent.tab()
    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getByLabelText('Cerrar'))
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(document.activeElement).toBe(opener))
  })
})

describe('GenericTable', () => {
  it('muestra 25 filas, ofrece el resto y nombra cada dato', async () => {
    const rows = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, name: `Persona ${index + 1}` }))
    render(<GenericTable columns={[{ key: 'name', label: 'Nombre' }]} rows={rows} />)
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('cell')).toHaveLength(25)
    expect(within(table).getAllByRole('cell')[0].getAttribute('data-label')).toBe('Nombre')
    await userEvent.click(screen.getByRole('button', { name: /Mostrar 5 más/ }))
    expect(within(table).getAllByRole('cell')).toHaveLength(30)
  })
})

describe('useSectionHash', () => {
  const Sections = () => {
    const [section, setSection] = useSectionHash(['uno', 'dos'], 'uno')
    return <button onClick={() => setSection('dos')}>{section}</button>
  }
  it('guarda la sección en la dirección y no abre una que no está permitida', async () => {
    window.location.hash = '#/prohibida'
    render(<Sections />)
    await userEvent.click(screen.getByText('uno'))
    await screen.findByText('dos')
    expect(window.location.hash).toBe('#/dos')
    window.location.hash = ''
  })
})
