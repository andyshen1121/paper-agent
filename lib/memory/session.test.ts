import { describe, it, expect, vi, beforeEach } from 'vitest'

// mock @upstash/redis（hoisted 到最前）
const mockRedis = {
  del: vi.fn(),
  rpush: vi.fn(),
  lrange: vi.fn(),
  ltrim: vi.fn(),
  expire: vi.fn(),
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

  it('getMessages returns parsed message list', async () => {
    mockRedis.lrange.mockResolvedValue([
      JSON.stringify({ role: 'user', content: 'msg1', timestamp: 1 }),
      JSON.stringify({ role: 'assistant', content: 'msg2', timestamp: 2 }),
    ])
    const sm = new SessionManager('test-session')
    const messages = await sm.getMessages()
    expect(messages).toHaveLength(2)
    expect(messages[0].role).toBe('user')
    expect(messages[1].content).toBe('msg2')
  })

  it('getMessages returns empty array when redis unavailable', async () => {
    mockRedis.lrange.mockRejectedValue(new Error('connection failed'))
    const sm = new SessionManager('test-session')
    const messages = await sm.getMessages()
    expect(messages).toEqual([])
  })

  it('destroy deletes only the messages key', async () => {
    mockRedis.del.mockResolvedValue(1)
    const sm = new SessionManager('test-session')
    await sm.destroy()
    expect(mockRedis.del).toHaveBeenCalledTimes(1)
    expect(mockRedis.del).toHaveBeenCalledWith('session:test-session:messages')
  })
})
