// Teclado en las ventanas (cualquier elemento con aria-modal="true"): al abrir, el foco entra; con Tab
// no se sale a la página de atrás; al cerrar, vuelve al botón que la abrió.
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const topDialog = () => {
  const dialogs = document.querySelectorAll<HTMLElement>('[aria-modal="true"]')
  return dialogs.length ? dialogs[dialogs.length - 1] : null
}

const focusables = (dialog: HTMLElement) =>
  Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((item) => !item.closest('[hidden]'))

export const startDialogFocus = (): (() => void) => {
  let current: HTMLElement | null = null
  let lastOutside: HTMLElement | null = null

  const onFocusIn = (event: FocusEvent) => {
    const target = event.target as HTMLElement
    if (!target.closest?.('[aria-modal="true"]')) lastOutside = target
  }

  const sync = () => {
    const dialog = topDialog()
    if (dialog === current) return
    current = dialog
    if (!dialog) {
      if (lastOutside?.isConnected) lastOutside.focus({ preventScroll: true })
      return
    }
    if (dialog.contains(document.activeElement)) return
    // Primero un campo para escribir; si no hay, el primer botón que no sea el de cerrar.
    const items = focusables(dialog)
    const field = items.find((item) => /^(INPUT|SELECT|TEXTAREA)$/.test(item.tagName))
    const action = items.find((item) => item.getAttribute('aria-label') !== 'Cerrar')
    ;(field ?? action ?? items[0])?.focus({ preventScroll: true })
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Tab') return
    const dialog = topDialog()
    if (!dialog) return
    const items = focusables(dialog)
    if (!items.length) return
    const first = items[0]
    const last = items[items.length - 1]
    const active = document.activeElement
    if (!dialog.contains(active)) {
      event.preventDefault()
      first.focus()
    } else if (event.shiftKey && active === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const observer = new MutationObserver(sync)
  observer.observe(document.body, { childList: true, subtree: true })
  document.addEventListener('focusin', onFocusIn)
  document.addEventListener('keydown', onKeyDown)
  return () => {
    observer.disconnect()
    document.removeEventListener('focusin', onFocusIn)
    document.removeEventListener('keydown', onKeyDown)
  }
}
