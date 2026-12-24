// Lista desplegable en la que se escribe para buscar: para elegir entre muchas personas o canciones.
import { useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { matchesWords, normalizeText } from '../utils/text'

export type SearchOption = { value: string; label: string; hint?: string; group?: string }

type SearchSelectProps = {
  label: ReactNode
  options: SearchOption[]
  value: string
  onChange: (value: string) => void
  placeholder?: string
  required?: boolean
  /** Texto de la opción vacía; sin él no se puede dejar en blanco desde la lista. */
  emptyLabel?: string
  help?: ReactNode
}

const MAX_VISIBLE = 60

const SearchSelect = ({
  label,
  options,
  value,
  onChange,
  placeholder = 'Escribe para buscar',
  required = false,
  emptyLabel,
  help,
}: SearchSelectProps) => {
  const id = useId()
  // null: cerrada (se ve lo elegido). Texto: abierta y buscando.
  const [query, setQuery] = useState<string | null>(null)
  const [active, setActive] = useState(0)
  const selected = options.find((option) => option.value === value)

  const found = useMemo(() => {
    if (query === null) return []
    const wanted = normalizeText(query)
    const base = emptyLabel ? [{ value: '', label: emptyLabel } as SearchOption, ...options] : options
    if (!wanted) return base
    // Lo que empieza igual va primero; el resto conserva su orden.
    const matches = options.filter((option) => matchesWords(`${option.label} ${option.hint ?? ''}`, wanted))
    const starts = matches.filter((option) => normalizeText(option.label).startsWith(wanted))
    return [...starts, ...matches.filter((option) => !starts.includes(option))]
  }, [options, query, emptyLabel])
  const visible = found.slice(0, MAX_VISIBLE)
  const open = query !== null

  const choose = (option: SearchOption) => {
    onChange(option.value)
    setQuery(null)
  }

  const move = (next: number) => {
    const index = Math.max(0, Math.min(visible.length - 1, next))
    setActive(index)
    document.getElementById(`${id}-${index}`)?.scrollIntoView?.({ block: 'nearest' })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        setQuery('')
        setActive(0)
      } else move(active + (event.key === 'ArrowDown' ? 1 : -1))
    } else if (event.key === 'Enter' && open) {
      event.preventDefault()
      if (visible[active]) choose(visible[active])
    } else if (event.key === 'Escape' && open) {
      // Cierra la lista, no la ventana que la contiene.
      event.stopPropagation()
      setQuery(null)
    }
  }

  return (
    <div className="field search-select">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="input"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && visible[active] ? `${id}-${active}` : undefined}
        autoComplete="off"
        value={query ?? selected?.label ?? ''}
        placeholder={selected ? selected.label : placeholder}
        required={required && !value}
        onClick={() => query === null && (setQuery(''), setActive(0))}
        onChange={(event) => {
          setQuery(event.target.value)
          setActive(0)
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setQuery(null)}
      />
      {open && (
        <ul className="search-select__list" id={`${id}-list`} role="listbox">
          {visible.length === 0 && <li className="search-select__empty">Sin coincidencias</li>}
          {visible.map((option, index) => (
            <li
              key={option.value || 'vacio'}
              id={`${id}-${index}`}
              role="option"
              aria-selected={option.value === value}
              className={index === active ? 'is-active' : ''}
              // mousedown: antes de que el campo pierda el foco y cierre la lista.
              onMouseDown={(event) => {
                event.preventDefault()
                choose(option)
              }}
              onMouseEnter={() => setActive(index)}
            >
              <span>{option.label}</span>
              {(option.hint || option.group) && (
                <small>{[option.hint, option.group].filter(Boolean).join(' · ')}</small>
              )}
            </li>
          ))}
          {found.length > MAX_VISIBLE && (
            <li className="search-select__empty">Hay {found.length - MAX_VISIBLE} más: sigue escribiendo.</li>
          )}
        </ul>
      )}
      {help}
    </div>
  )
}

export default SearchSelect
