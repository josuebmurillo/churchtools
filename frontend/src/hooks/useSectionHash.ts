import { useCallback, useSyncExternalStore } from 'react'

const subscribe = (listener: () => void) => {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}
const readHash = () => window.location.hash.replace(/^#\/?/, '')

/**
 * Sección abierta, guardada en la dirección (#/calendario): recargar no la pierde, el botón Atrás
 * vuelve a la anterior y se puede compartir el enlace. Si no está permitida, se usa `fallback`.
 */
export const useSectionHash = <T extends string>(
  allowed: readonly T[],
  fallback: T
): [T, (section: T) => void] => {
  const hash = useSyncExternalStore(subscribe, readHash)
  const section = allowed.find((item) => item === hash) ?? fallback
  const setSection = useCallback((next: T) => {
    if (readHash() !== next) window.location.hash = `/${next}`
  }, [])
  return [section, setSection]
}
