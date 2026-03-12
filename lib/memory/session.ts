import { Redis as UpstashRedis } from '@upstash/redis'
import IORedis from 'ioredis'

// ThesisContext 仍然保留，供 planner/chat 等 agent 使用
// 不再由 SessionManager 从 Redis 构建，改为由 API 路由从 request body 组装
export interface ThesisContext {
  thesis_title: string
  research_question: string
  outline: Record<string, unknown>
  references: Reference[]
  progress: Record<string, 'pending' | 'generating' | 'done' | 'error'>
  messages: Message[]
}

export interface Reference {
  id: string
  title: string
  authors: string[]
  year: number
  source: string
  url?: string
  doi?: string
  bibtex?: string
  gb7714?: string
}

export interface Message {
  role: 'user' | 'assistant'
  content: string
  timestamp: number
}

const SESSION_TTL = 60 * 60 * 24 // 1 day
const MAX_MESSAGES = 20

// Redis 操作接口 — 仅保留 messages 所需的方法
interface RedisAdapter {
  del(key: string): Promise<void>
  rpush(key: string, value: string): Promise<void>
  lrange(key: string, start: number, stop: number): Promise<string[]>
  ltrim(key: string, start: number, stop: number): Promise<void>
  expire(key: string, seconds: number): Promise<void>
}

// Upstash REST adapter
class UpstashAdapter implements RedisAdapter {
  private client: UpstashRedis
  constructor() {
    this.client = UpstashRedis.fromEnv({ automaticDeserialization: false, retry: { retries: 0 } })
  }
  async del(key: string) {
    await this.client.del(key)
  }
  async rpush(key: string, value: string) {
    await this.client.rpush(key, value)
  }
  async lrange(key: string, start: number, stop: number) {
    return (await this.client.lrange(key, start, stop)) as string[]
  }
  async ltrim(key: string, start: number, stop: number) {
    await this.client.ltrim(key, start, stop)
  }
  async expire(key: string, seconds: number) {
    await this.client.expire(key, seconds)
  }
}

// Local Redis (ioredis) adapter
class LocalRedisAdapter implements RedisAdapter {
  private client: IORedis
  constructor(url: string) {
    this.client = new IORedis(url, { maxRetriesPerRequest: 2 })
  }
  async del(key: string) {
    await this.client.del(key)
  }
  async rpush(key: string, value: string) {
    await this.client.rpush(key, value)
  }
  async lrange(key: string, start: number, stop: number) {
    return this.client.lrange(key, start, stop)
  }
  async ltrim(key: string, start: number, stop: number) {
    await this.client.ltrim(key, start, stop)
  }
  async expire(key: string, seconds: number) {
    await this.client.expire(key, seconds)
  }
}

// 单例：选择可用的 Redis 连接
let _adapter: RedisAdapter | null | undefined
function getAdapter(): RedisAdapter | null {
  if (_adapter !== undefined) return _adapter

  // 优先本地 Redis
  const localUrl = process.env.REDIS_URL
  if (localUrl) {
    _adapter = new LocalRedisAdapter(localUrl)
    return _adapter
  }

  // 其次 Upstash REST
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL ?? ''
  if (upstashUrl.length > 0 && !upstashUrl.includes('placeholder')) {
    _adapter = new UpstashAdapter()
    return _adapter
  }

  _adapter = null
  return null
}

export class SessionManager {
  private redis: RedisAdapter | null
  private messagesKey: string

  constructor(sessionId: string) {
    this.redis = getAdapter()
    this.messagesKey = `session:${sessionId}:messages`
  }

  async addMessage(message: Message): Promise<void> {
    if (!this.redis) return
    try {
      // 去重：读最后一条，避免 planner 和 skill 路由重复写入同一条消息
      const last = await this.redis.lrange(this.messagesKey, -1, -1)
      if (last.length > 0) {
        const lastMsg = JSON.parse(last[0]) as Message
        if (lastMsg.role === message.role && lastMsg.content === message.content) return
      }
      // RPUSH 原子追加，不需要先读全部再写回
      await this.redis.rpush(this.messagesKey, JSON.stringify(message))
      // 保留最新 MAX_MESSAGES 条
      await this.redis.ltrim(this.messagesKey, -MAX_MESSAGES, -1)
      await this.redis.expire(this.messagesKey, SESSION_TTL)
    } catch (err) {
      console.error('[SessionManager] addMessage failed:', err)
    }
  }

  async getMessages(): Promise<Message[]> {
    if (!this.redis) return []
    try {
      const msgStrings = await this.redis.lrange(this.messagesKey, 0, -1)
      return msgStrings.map(s => JSON.parse(s) as Message)
    } catch {
      return []
    }
  }

  async destroy(): Promise<void> {
    if (!this.redis) return
    await this.redis.del(this.messagesKey).catch(() => {})
  }
}
