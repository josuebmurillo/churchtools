import { describe, expect, it } from 'vitest'
import { shouldRefresh, tokenExpiresAt } from './session'

const makeToken = (payload: object) => {
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.firma`
}

describe('vencimiento del token', () => {
  it('lee exp del JWT (en milisegundos)', () => {
    expect(tokenExpiresAt(makeToken({ sub: '1', exp: 1_800_000_000 }))).toBe(1_800_000_000_000)
  })

  it('devuelve null si no hay token o no se puede leer', () => {
    expect(tokenExpiresAt(null)).toBeNull()
    expect(tokenExpiresAt('no-es-un-jwt')).toBeNull()
    expect(tokenExpiresAt('a.b.c')).toBeNull()
    expect(tokenExpiresAt(makeToken({ sub: '1' }))).toBeNull()
  })
})

describe('cuándo renovar la sesión', () => {
  const now = 1_000_000_000_000
  const minutes = (value: number) => value * 60_000

  it('renueva si quedan menos de 15 minutos y hubo uso reciente', () => {
    expect(shouldRefresh(now + minutes(10), now - minutes(2), now)).toBe(true)
  })

  it('no renueva si todavía falta mucho', () => {
    expect(shouldRefresh(now + minutes(40), now, now)).toBe(false)
  })

  it('no renueva si nadie la usa hace más de 10 minutos (la sesión vence sola)', () => {
    expect(shouldRefresh(now + minutes(5), now - minutes(11), now)).toBe(false)
  })

  it('no renueva un token ya vencido ni uno ilegible', () => {
    expect(shouldRefresh(now - 1, now, now)).toBe(false)
    expect(shouldRefresh(null, now, now)).toBe(false)
  })
})
