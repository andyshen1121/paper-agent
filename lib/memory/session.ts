import { Redis } from '@upstash/redis'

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
  bibtex?: string
  gb7714?: string
}

export interface Message {
  role: 'user' | 'assistant'
  content: string
  timestamp: number
}

const SESSION_TTL = 60 * 60 * 24 * 7 // 7 days
const MAX_MESSAGES = 20

export class SessionManager {
  private redis: Redis
  private key: string

  constructor(sessionId: string) {
    this.redis = Redis.fromEnv()
    this.key = `session:${sessionId}`
  }

  async get(): Promise<Partial<Record<string, string>>> {
    return (await this.redis.hgetall(this.key)) ?? {}
  }

  async set(field: string, value: unknown): Promise<void> {
    try {
      const serialized = typeof value === 'string' ? value : JSON.stringify(value)
      await this.redis.hset(this.key, { [field]: serialized })
      await this.redis.expire(this.key, SESSION_TTL)
    } catch {
      // Redis unavailable in local dev — skip persistence
    }
  }

  async addMessage(message: Message): Promise<void> {
    try {
      const raw = await this.redis.hgetall(this.key) as Record<string, string> | null
      const messages: Message[] = raw?.messages ? JSON.parse(raw.messages) : []
      messages.push(message)
      const trimmed = messages.slice(-MAX_MESSAGES)
      await this.set('messages', trimmed)
    } catch {
      // Redis unavailable in local dev — skip persistence
    }
  }

  async getContext(): Promise<ThesisContext> {
    try {
      const raw = (await this.redis.hgetall(this.key) ?? {}) as Record<string, string>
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
    await this.redis.del(this.key)
  }
}
