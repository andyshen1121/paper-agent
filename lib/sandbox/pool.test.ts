import { describe, it, expect } from 'vitest'
import { SandboxPool } from './pool'

describe('SandboxPool', () => {
  it('executes all tasks and returns results in order', async () => {
    const pool = new SandboxPool({ concurrency: 3 })
    const tasks = [
      async () => 'result-1',
      async () => 'result-2',
      async () => 'result-3',
    ]
    const results = await pool.run(tasks)
    expect(results).toEqual(['result-1', 'result-2', 'result-3'])
  })

  it('respects concurrency limit', async () => {
    const pool = new SandboxPool({ concurrency: 2 })
    let concurrent = 0
    let maxConcurrent = 0

    const tasks = Array.from({ length: 5 }, () => async () => {
      concurrent++
      maxConcurrent = Math.max(maxConcurrent, concurrent)
      await new Promise(r => setTimeout(r, 10))
      concurrent--
      return 'done'
    })

    await pool.run(tasks)
    expect(maxConcurrent).toBeLessThanOrEqual(2)
  })

  it('runSettled collects errors without stopping other tasks', async () => {
    const pool = new SandboxPool({ concurrency: 3 })
    const tasks = [
      async () => 'ok',
      async (): Promise<string> => { throw new Error('fail') },
      async () => 'also-ok',
    ]
    const results = await pool.runSettled(tasks)
    expect(results[0].status).toBe('fulfilled')
    expect(results[1].status).toBe('rejected')
    expect(results[2].status).toBe('fulfilled')
  })

  it('exported singleton is a SandboxPool instance', async () => {
    const { sandboxPool } = await import('./pool')
    expect(sandboxPool).toBeInstanceOf(SandboxPool)
  })
})
