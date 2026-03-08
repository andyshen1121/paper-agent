import { describe, it, expect, vi } from 'vitest'

const mockRedis = {
  hgetall: vi.fn(),
  hset: vi.fn(),
  expire: vi.fn(),
  del: vi.fn(),
}

vi.mock('@upstash/redis', () => ({
  Redis: {
    fromEnv: vi.fn(() => mockRedis)
  }
}))

import { SessionManager } from './session'

describe('SessionManager', () => {
  it('buildContext returns empty defaults for missing fields', () => {
    const sm = new SessionManager('test-session')
    const ctx = sm.buildContext({})
    expect(ctx.thesis_title).toBe('')
    expect(ctx.research_question).toBe('')
    expect(ctx.outline).toEqual({})
    expect(ctx.references).toEqual([])
    expect(ctx.messages).toEqual([])
  })

  it('buildContext parses JSON fields correctly', () => {
    const sm = new SessionManager('test-session')
    const ctx = sm.buildContext({
      thesis_title: '机器学习在医学影像中的应用',
      research_question: '深度学习能否提升诊断准确率？',
      outline_json: JSON.stringify({ chapters: [] }),
      references: JSON.stringify([{ id: '1', title: 'Test', authors: [], year: 2024, source: 'Test' }]),
      progress: JSON.stringify({ ch1: 'done' }),
      messages: JSON.stringify([{ role: 'user', content: 'hello', timestamp: 123 }]),
    })
    expect(ctx.thesis_title).toBe('机器学习在医学影像中的应用')
    expect(ctx.outline).toEqual({ chapters: [] })
    expect(ctx.references).toHaveLength(1)
    expect(ctx.progress).toEqual({ ch1: 'done' })
    expect(ctx.messages).toHaveLength(1)
  })

  it('set serializes non-string values to JSON', async () => {
    mockRedis.hset.mockResolvedValue(1)
    mockRedis.expire.mockResolvedValue(1)
    const sm = new SessionManager('test-session')
    await sm.set('references', [{ id: '1', title: 'Test', authors: [], year: 2024, source: 'Test' }])
    expect(mockRedis.hset).toHaveBeenCalledWith(
      'session:test-session',
      expect.objectContaining({ references: expect.stringContaining('"id":"1"') })
    )
  })
})
