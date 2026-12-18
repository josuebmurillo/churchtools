import { describe, expect, it } from 'vitest'
import {
  buildForVariant,
  canUseBuild,
  getAllowedSections,
  getAllowedVariants,
  getRoleVariant,
  readableDetail,
} from './api'

describe('mensajes de error del servidor', () => {
  it('usa el detail del backend', () => {
    expect(readableDetail('{"detail":"Esa persona ya está en el equipo."}', 400)).toBe('Esa persona ya está en el equipo.')
  })

  it('traduce errores de validación (422) a una frase', () => {
    const raw = JSON.stringify({ detail: [{ loc: ['body', 'name'], msg: 'Field required' }] })
    expect(readableDetail(raw, 422)).toMatch(/Revisa los datos/)
  })

  it('no muestra HTML ni respuestas vacías', () => {
    expect(readableDetail('<html>502 Bad Gateway</html>', 502)).toMatch(/servidor/)
    expect(readableDetail('', 403)).toMatch(/permiso/)
    expect(readableDetail('', 404)).toMatch(/No se encontró/)
    expect(readableDetail('', 418)).toMatch(/error 418/)
  })

  it('un texto plano se muestra tal cual', () => {
    expect(readableDetail('Algo salió mal', 400)).toBe('Algo salió mal')
  })
})

describe('vistas por rol', () => {
  it('reconoce los nombres de rol en español e inglés', () => {
    expect(getRoleVariant('Administración')).toBe('admin')
    expect(getRoleVariant('musicos')).toBe('music')
    expect(getRoleVariant('Voluntarios')).toBe('volunteers')
    expect(getRoleVariant('otro')).toBeNull()
  })

  it('Voluntarios se abre en la app de administración', () => {
    expect(buildForVariant('volunteers')).toBe('admin')
    expect(buildForVariant('music')).toBe('music')
    expect(canUseBuild(['volunteers'], 'admin')).toBe(true)
    expect(canUseBuild(['volunteers'], 'music')).toBe(false)
    expect(canUseBuild(['music'], 'admin')).toBe(false)
  })

  it('junta las vistas de todos los roles sin repetir', () => {
    const roles = [
      { id: 1, name: 'admin' },
      { id: 2, name: 'Administracion' },
      { id: 3, name: 'volunteers' },
    ]
    expect(getAllowedVariants(roles).sort()).toEqual(['admin', 'volunteers'])
  })
})

describe('secciones del menú', () => {
  it('los permisos de escritura no abren una sección', () => {
    const permissions = [
      { id: 1, name: 'admin:personas' },
      { id: 2, name: 'admin:comunicados' },
      { id: 3, name: 'admin:mapa' },
    ]
    expect(getAllowedSections('admin', permissions)).toEqual(['mapa'])
  })
})
