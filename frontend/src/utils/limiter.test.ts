import { describe, expect, it } from 'vitest'
import { createLimiter } from './limiter'

const deferred = () => {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('createLimiter', () => {
  it('nunca corre más tareas que el límite y respeta el orden', async () => {
    const run = createLimiter(2)
    let running = 0
    let maxRunning = 0
    const started: number[] = []
    const gates = [0, 1, 2, 3, 4].map(() => deferred())

    const all = gates.map((gate, index) =>
      run(async () => {
        started.push(index)
        running += 1
        maxRunning = Math.max(maxRunning, running)
        await gate.promise
        running -= 1
        return index
      })
    )

    await Promise.resolve()
    expect(started).toEqual([0, 1])
    gates.forEach((gate) => gate.resolve())
    expect(await Promise.all(all)).toEqual([0, 1, 2, 3, 4])
    expect(started).toEqual([0, 1, 2, 3, 4])
    expect(maxRunning).toBe(2)
  })

  it('libera el lugar aunque la tarea falle', async () => {
    const run = createLimiter(1)
    await expect(run(async () => Promise.reject(new Error('falló')))).rejects.toThrow('falló')
    expect(await run(async () => 'sigue')).toBe('sigue')
  })
})
