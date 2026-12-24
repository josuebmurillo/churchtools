import { useState, type CSSProperties, type ReactNode } from 'react'

export type GenericColumn<T> = {
  key: keyof T
  label?: string
  render?: (value: T[keyof T], row: T) => ReactNode
}

export type GenericTableProps<T> = {
  columns: GenericColumn<T>[]
  rows: T[]
  loading?: boolean
  emptyMessage?: string
  className?: string
  /** Filas que se muestran de entrada; el resto, con «Mostrar más». */
  pageSize?: number
}

const plainValue = (value: unknown): string =>
  ['string', 'number', 'boolean'].includes(typeof value) && value !== '' ? String(value) : '—'

/** Tabla en computadora; en celular cada fila es una tarjeta con el nombre de cada dato. */
function GenericTable<T extends object>({
  columns,
  rows,
  loading,
  emptyMessage,
  className = '',
  pageSize = 25,
}: GenericTableProps<T>) {
  const [limit, setLimit] = useState(pageSize)
  const visible = rows.slice(0, limit)
  const hasActions = columns[columns.length - 1]?.label === 'Acciones'
  const remaining = rows.length - visible.length

  return (
    <>
      <div
        className={`module-table data-table ${hasActions ? 'data-table--actions' : ''} ${className}`}
        role="table"
        aria-rowcount={rows.length + 1}
        style={{ '--cols': columns.length } as CSSProperties}
      >
        <div className="module-table__inner" role="rowgroup">
          <div className="table-header" role="row">
            {columns.map((col) => (
              <span key={String(col.key)} role="columnheader">
                {col.label ?? String(col.key)}
              </span>
            ))}
          </div>
          {loading ? (
            <div className="table-row loading">Cargando...</div>
          ) : rows.length === 0 ? (
            <div className="table-row loading">{emptyMessage ?? 'Sin datos'}</div>
          ) : (
            visible.map((row, index) => (
              <div className="table-row" role="row" key={(row as { id?: number }).id ?? `row-${index}`}>
                {columns.map((col) => (
                  <span key={String(col.key)} role="cell" data-label={col.label ?? String(col.key)}>
                    {col.render ? col.render(row[col.key], row) : plainValue(row[col.key])}
                  </span>
                ))}
              </div>
            ))
          )}
        </div>
      </div>
      {!loading && remaining > 0 && (
        <button className="action-button ghost table-more" type="button" onClick={() => setLimit(limit + pageSize)}>
          Mostrar {Math.min(pageSize, remaining)} más (quedan {remaining})
        </button>
      )}
    </>
  )
}

export default GenericTable
