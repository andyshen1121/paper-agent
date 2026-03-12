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
  // List 操作（用于 messages，避免 read-modify-write 竞态）
  rpush(key: string, value: string): Promise<void>
  lrange(key: string, start: number, stop: number): Promise<string[]>
  ltrim(key: string, start: number, stop: number): Promise<void>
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
  async rpush(key: string, value: string) {
    await this.client.rpush(key, value)
  }
  async lrange(key: string, start: number, stop: number) {
    return (await this.client.lrange(key, start, stop)) as string[]
  }
  async ltrim(key: string, start: number, stop: number) {
    await this.client.ltrim(key, start, stop)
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
  async rpush(key: string, value: string) {
    await this.client.rpush(key, value)
  }
  async lrange(key: string, start: number, stop: number) {
    return this.client.lrange(key, start, stop)
  }
  async ltrim(key: string, start: number, stop: number) {
    await this.client.ltrim(key, start, stop)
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
  private messagesKey: string

  constructor(sessionId: string) {
    this.redis = getAdapter()
    this.key = `session:${sessionId}`
    this.messagesKey = `session:${sessionId}:messages`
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

  async getContext(): Promise<ThesisContext> {
    if (!this.redis) return this.buildContext({}, [])
    try {
      const [raw, msgStrings] = await Promise.all([
        this.redis.hgetall(this.key),
        this.redis.lrange(this.messagesKey, 0, -1),
      ])
      const messages = msgStrings.map(s => JSON.parse(s) as Message)
      return this.buildContext(raw ?? {}, messages)
    } catch {
      return this.buildContext({}, [])
    }
  }

  buildContext(raw: Record<string, string>, messages: Message[]): ThesisContext {
    return {
      thesis_title:      raw.thesis_title ?? '',
      research_question: raw.research_question ?? '',
      outline:           raw.outline_json ? JSON.parse(raw.outline_json) : {},
      references:        raw.references ? JSON.parse(raw.references) : [],
      progress:          raw.progress ? JSON.parse(raw.progress) : {},
      messages,
    }
  }

  async destroy(): Promise<void> {
    if (!this.redis) return
    await Promise.allSettled([
      this.redis.del(this.key),
      this.redis.del(this.messagesKey),
    ])
  }
}
