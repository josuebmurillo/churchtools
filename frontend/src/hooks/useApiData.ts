import { useCallback, useEffect, useState } from 'react'
import { fetchJson } from '../services/api'

export type DataState<T> = {
  data: T
  loading: boolean
  /** Ya respondió al menos una vez (bien o con error). */
  loaded: boolean
  error?: string | null
  refresh: () => void
}

/**
 * Lee `url` y permite volver a pedirla con refresh(). Con `enabled` en false no pide nada: cuando
 * pasa a true los trae, y si ya había los actualiza sin borrar lo que se ve.
 */
export const useApiData = <T,>(url: string, initial: T, enabled = true): DataState<T> => {
  const [data, setData] = useState<T>(initial)
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [refreshIndex, setRefreshIndex] = useState(0)

  const refresh = useCallback(() => {
    setLoading(true)
    setRefreshIndex((prev) => prev + 1)
  }, [])

  useEffect(() => {
    if (!enabled) return
    let mounted = true
    fetchJson<T>(url)
      .then((payload) => {
        if (!mounted) return
        // Si el payload no es un array, usa el valor inicial (por defecto [])
        if (Array.isArray(payload)) {
          setData(payload as T)
        } else if (payload === undefined || payload === null) {
          setData(initial)
        } else {
          setData(payload)
        }
        setError(null)
      })
      .catch((err) => {
        if (!mounted) return
        setError(err instanceof Error ? err.message : 'Error consultando API')
      })
      .finally(() => {
        if (!mounted) return
        setLoading(false)
        setLoaded(true)
      })
    return () => {
      mounted = false
    }
  }, [url, refreshIndex, enabled])

  return { data, loading, loaded, error, refresh }
}
