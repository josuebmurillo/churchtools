/**
 * Limita cuántas tareas corren a la vez: las demás esperan en fila, en orden de llegada.
 * Se usa para descargar las pistas del ensayo sin acaparar las conexiones del navegador.
 */
export const createLimiter = (maxParallel: number) => {
  let active = 0
  const queue: Array<() => void> = []

  const acquire = () =>
    new Promise<void>((resolve) => {
      if (active < maxParallel) {
        active += 1
        resolve()
      } else {
        queue.push(resolve)
      }
    })

  // El lugar pasa directo al siguiente de la fila, así nunca corren más de maxParallel.
  const release = () => {
    const next = queue.shift()
    if (next) next()
    else active -= 1
  }

  return async <T>(task: () => Promise<T>): Promise<T> => {
    await acquire()
    try {
      return await task()
    } finally {
      release()
    }
  }
}
