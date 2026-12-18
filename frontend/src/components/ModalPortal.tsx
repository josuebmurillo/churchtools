import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

// Dibuja un modal directamente en <body>. Los paneles con backdrop-filter (efecto vidrio)
// convierten `position: fixed` en relativo al panel, y en listas largas el modal quedaba
// centrado fuera de la vista.
const ModalPortal = ({ children }: { children: ReactNode }) => createPortal(children, document.body)

export default ModalPortal
