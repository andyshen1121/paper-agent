import { describe, it, expect, vi, beforeEach } from 'vitest'

// mock @upstash/redis（hoisted 到最前）
const mockRedis = {
  hgetall: vi.fn(),
  hset: vi.fn(),
  expire: vi.fn(),
  del: vi.fn(),
  rpush: vi.fn(),
  lrange: vi.fn(),
  ltrim: vi.fn(),
}

vi.mock('@upstash/redis', () => ({
  Redis: {
    fromEnv: vi.fn(() => mockRedis)
  }
}))

// 设置 env var 后再导入模块，确保 UpstashAdapter 被初始化
vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://test.upstash.io')

const { SessionManager } = await import('./session')

describe('SessionManager', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('buildContext returns empty defaults for missing fields', () => {
    const sm = new SessionManager('test-session')
    const ctx = sm.buildContext({}, [])
    expect(ctx.thesis_title).toBe('')
    expect(ctx.research_question).toBe('')
    expect(ctx.outline).toEqual({})
    expect(ctx.references).toEqual([])
    expect(ctx.messages).toEqual([])
  })

  it('buildContext parses JSON fields correctly', () => {
    const sm = new SessionManager('test-session')
    const messages = [{ role: 'user' as const, content: 'hello', timestamp: 123 }]
    const ctx = sm.buildContext({
      thesis_title: '机器学习在医学影像中的应用',
      research_question: '深度学习能否提升诊断准确率？',
      outline_json: JSON.stringify({ chapters: [] }),
      references: JSON.stringify([{ id: '1', title: 'Test', authors: [], year: 2024, source: 'Test' }]),
      progress: JSON.stringify({ ch1: 'done' }),
    }, messages)
    expect(ctx.thesis_title).toBe('机器学习在医学影像中的应用')
    expect(ctx.outline).toEqual({ chapters: [] })
    expect(ctx.references).toHaveLength(1)
    expect(ctx.progress).toEqual({ ch1: 'done' })
    expect(ctx.messages).toHaveLength(1)
    expect(ctx.messages[0].content).toBe('hello')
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

  it('addMessage uses RPUSH and skips duplicate last message', async () => {
    const sm = new SessionManager('test-session')

    // 模拟已有最后一条 user 消息 "hello"
    mockRedis.lrange.mockResolvedValue([JSON.stringify({ role: 'user', content: 'hello', timestamp: 1 })])
    mockRedis.rpush.mockResolvedValue(1)
    mockRedis.ltrim.mockResolvedValue('OK')
    mockRedis.expire.mockResolvedValue(1)

    // 重复消息应被跳过
    await sm.addMessage({ role: 'user', content: 'hello', timestamp: 2 })
    expect(mockRedis.rpush).not.toHaveBeenCalled()

    // 不同内容应被追加
    mockRedis.lrange.mockResolvedValue([JSON.stringify({ role: 'user', content: 'hello', timestamp: 1 })])
    await sm.addMessage({ role: 'user', content: 'world', timestamp: 3 })
    expect(mockRedis.rpush).toHaveBeenCalledWith(
      'session:test-session:messages',
      expect.stringContaining('"world"')
    )
    expect(mockRedis.ltrim).toHaveBeenCalledWith('session:test-session:messages', -20, -1)
  })

  it('getContext reads hash and messages list in parallel', async () => {
    mockRedis.hgetall.mockResolvedValue({
      thesis_title: '测试题目',
      research_question: '研究问题',
    })
    mockRedis.lrange.mockResolvedValue([
      JSON.stringify({ role: 'user', content: 'msg1', timestamp: 1 }),
      JSON.stringify({ role: 'assistant', content: 'msg2', timestamp: 2 }),
    ])
    const sm = new SessionManager('test-session')
    const ctx = await sm.getContext()
    expect(ctx.thesis_title).toBe('测试题目')
    expect(ctx.messages).toHaveLength(2)
    expect(ctx.messages[0].role).toBe('user')
    expect(ctx.messages[1].content).toBe('msg2')
  })
})
