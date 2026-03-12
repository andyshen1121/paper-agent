import { Redis as UpstashRedis } from '@upstash/redis'
import IORedis from 'ioredis'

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

// 统一 Redis 操作接口
interface RedisAdapter {
  hgetall(key: string): Promise<Record<string, string> | null>
  hset(key: string, fields: Record<string, string>): Promise<void>
  expire(key: string, seconds: number): Promise<void>
  del(key: string): Promise<void>
}

// Upstash REST adapter
class UpstashAdapter implements RedisAdapter {
  private client: UpstashRedis
  constructor() {
    this.client = UpstashRedis.fromEnv({ automaticDeserialization: false, retry: { retries: 0 } })
  }
  async hgetall(key: string) {
    return (await this.client.hgetall(key) as Record<string, string> | null) ?? null
  }
  async hset(key: string, fields: Record<string, string>) {
    await this.client.hset(key, fields)
  }
  async expire(key: string, seconds: number) {
    await this.client.expire(key, seconds)
  }
  async del(key: string) {
    await this.client.del(key)
  }
}

// Local Redis (ioredis) adapter
class LocalRedisAdapter implements RedisAdapter {
  private client: IORedis
  constructor(url: string) {
    this.client = new IORedis(url, { maxRetriesPerRequest: 2 })
  }
  async hgetall(key: string) {
    const data = await this.client.hgetall(key)
    return Object.keys(data).length > 0 ? data : null
  }
  async hset(key: string, fields: Record<string, string>) {
    const args: string[] = []
    for (const [k, v] of Object.entries(fields)) { args.push(k, v) }
    await this.client.hset(key, ...args)
  }
  async expire(key: string, seconds: number) {
    await this.client.expire(key, seconds)
  }
  async del(key: string) {
    await this.client.del(key)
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
  private key: string

  constructor(sessionId: string) {
    this.redis = getAdapter()
    this.key = `session:${sessionId}`
  }

  async get(): Promise<Partial<Record<string, string>>> {
    if (!this.redis) return {}
    try {
      return (await this.redis.hgetall(this.key)) ?? {}
    } catch {
      return {}
    }
  }

  async set(field: string, value: unknown): Promise<void> {
    if (!this.redis) return
    try {
      const serialized = typeof value === 'string' ? value : JSON.stringify(value)
      await this.redis.hset(this.key, { [field]: serialized })
      await this.redis.expire(this.key, SESSION_TTL)
    } catch (err) {
      console.error(`[SessionManager] set(${field}) failed:`, err)
    }
  }

  async addMessage(message: Message): Promise<void> {
    if (!this.redis) return
    try {
      const raw = await this.redis.hgetall(this.key)
      const messages: Message[] = raw?.messages ? JSON.parse(raw.messages) : []
      // 去重：如果最近同角色的消息内容相同，跳过（防止 planner 和 skill 路由双写）
      const lastSameRole = [...messages].reverse().find(m => m.role === message.role)
      if (lastSameRole && lastSameRole.content === message.content) return
      messages.push(message)
      const trimmed = messages.slice(-MAX_MESSAGES)
      await this.set('messages', trimmed)
    } catch (err) {
      console.error('[SessionManager] addMessage failed:', err)
    }
  }

  async getContext(): Promise<ThesisContext> {
    if (!this.redis) return this.buildContext({})
    try {
      const raw = (await this.redis.hgetall(this.key)) ?? {}
      return this.buildContext(raw)
    } catch {
      return this.buildContext({})
    }
  }

  buildContext(raw: Record<string, string>): ThesisContext {
    return {
      thesis_title:      raw.thesis_title ?? '',
      research_question: raw.research_question ?? '',
      outline:           raw.outline_json ? JSON.parse(raw.outline_json) : {},
      references:        raw.references ? JSON.parse(raw.references) : [],
      progress:          raw.progress ? JSON.parse(raw.progress) : {},
      messages:          raw.messages ? JSON.parse(raw.messages) : [],
    }
  }

  async destroy(): Promise<void> {
    if (!this.redis) return
    await this.redis.del(this.key)
  }
}
