// Confirmar algo antes de hacerlo, con la ventana de la app en vez de la del navegador:
//   if (!(await confirmAction('¿Borrar el turno?'))) return
export type ConfirmRequest = { message: string; action: string; resolve: (accepted: boolean) => void }

let pending: ConfirmRequest | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((listener) => listener())

export const subscribeConfirm = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export const pendingConfirm = () => pending

export const confirmAction = (message: string, action = 'Sí, continuar'): Promise<boolean> =>
  new Promise((resolve) => {
    pending?.resolve(false)
    pending = { message, action, resolve }
    notify()
  })

export const answerConfirm = (accepted: boolean) => {
  const request = pending
  pending = null
  notify()
  request?.resolve(accepted)
}
