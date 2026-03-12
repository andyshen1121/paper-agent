# 会话存储架构重构：消除 Redis Hash，前端驱动上下文

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 消除 `session:{id}` Redis Hash，改为前端在每次请求中传递结构化上下文（thesis_title、research_question、outline、references、progress），简化数据流为单一来源。

**Architecture:** 前端 WorkspaceShell 已维护所有论文状态（thesisTitle、outline、references、progress 等）。当前后端通过 Redis Hash 冗余存储同样的数据，形成双写。重构后，前端在每次 API 调用中传递所需上下文字段，后端不再读写 Redis Hash。Redis List（messages）保留用于多轮对话上下文。

**Tech Stack:** Next.js 16, TypeScript, Upstash Redis (仅保留 List), Vitest

---

## 变更影响分析

### 当前数据流（双写）

```
topic agent 输出 → session.set('thesis_title') → Redis Hash
                → SSE done event → 前端 setThesisTitle()

outline agent 输出 → session.set('outline_json') → Redis Hash
                   → SSE done event → 前端 setOutline()

后续请求 → 后端从 Redis Hash 读取 → 构建 prompt
```

### 重构后数据流（单一来源）

```
topic agent 输出 → SSE done event → 前端 setThesisTitle() + setResearchQuestion()

后续请求 → 前端在 request body 中传递 → 后端直接使用
```

### 需要变更的文件

| 文件 | 变更类型 | 说明 |
|------|---------|------|
| `lib/memory/session.ts` | 修改 | 移除 Hash 相关方法（`get`、`set`），移除 `ThesisContext` 中的结构化字段，保留 messages |
| `lib/memory/session.test.ts` | 修改 | 更新测试，移除 Hash 相关用例 |
| `app/api/planner/route.ts` | 修改 | 从 request body 读取上下文 |
| `app/api/skills/topic/route.ts` | 修改 | 移除 `session.set()` |
| `app/api/skills/outline/route.ts` | 修改 | 从 request body 读取上下文，移除 `session.set()` |
| `app/api/skills/reference/route.ts` | 修改 | 从 request body 读取上下文，移除 `session.set()` |
| `app/api/skills/write/route.ts` | 修改 | 从 request body 读取上下文，移除 `session.set()` |
| `app/api/skills/chat/route.ts` | 修改 | 从 request body 读取上下文 |
| `app/api/export/route.ts` | 修改 | 从 request body 读取 thesis_title |
| `lib/agents/planner.ts` | 修改 | `plan()` 方法签名不变（仍接收 ThesisContext），但 ThesisContext 来源改变 |
| `lib/agents/chat.ts` | 修改 | `buildChatSystemPrompt()` 参数微调 |
| `app/(web)/.../WorkspaceShell.tsx` | 修改 | 新增 `researchQuestion` 状态，各 API 调用传递上下文 |
| `app/(web)/.../types.ts` | 修改 | 新增 `ThesisContext` 前端类型（或复用） |

---

## Chunk 1: 后端 SessionManager 精简 + 测试

### Task 1: 精简 ThesisContext 接口和 SessionManager

**Files:**
- Modify: `lib/memory/session.ts`
- Test: `lib/memory/session.test.ts`

**说明:** SessionManager 只保留消息管理职责。ThesisContext 接口仍然保留（供 planner/chat 等 agent 使用），但它不再从 Redis Hash 构建，而是由 API 路由从 request body 组装。

- [ ] **Step 1: 更新 session.test.ts — 移除 Hash 相关测试，保留 messages 测试**

移除 `buildContext returns empty defaults`、`buildContext parses JSON fields`、`set serializes non-string values` 三个测试。保留 `addMessage` 和 `getContext`（改为只测 messages 部分）的测试。新增一个测试验证 `getMessages()` 方法。

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest'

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

vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://test.upstash.io')

const { SessionManager } = await import('./session')

describe('SessionManager', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('addMessage uses RPUSH and skips duplicate last message', async () => {
    const sm = new SessionManager('test-session')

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
})
```

- [ ] **Step 2: 运行测试，确认失败（getMessages 方法不存在）**

Run: `npx vitest run lib/memory/session.test.ts`
Expected: FAIL — `sm.getMessages is not a function`

- [ ] **Step 3: 重构 session.ts**

```typescript
import { Redis as UpstashRedis } from '@upstash/redis'
import IORedis from 'ioredis'

// ThesisContext 仍然保留，但不再由 SessionManager 构建
// 改为由各 API 路由从 request body 组装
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

// RedisAdapter 接口 — 只保留 messages 所需的方法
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

  const localUrl = process.env.REDIS_URL
  if (localUrl) {
    _adapter = new LocalRedisAdapter(localUrl)
    return _adapter
  }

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
      const last = await this.redis.lrange(this.messagesKey, -1, -1)
      if (last.length > 0) {
        const lastMsg = JSON.parse(last[0]) as Message
        if (lastMsg.role === message.role && lastMsg.content === message.content) return
      }
      await this.redis.rpush(this.messagesKey, JSON.stringify(message))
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
```

- [ ] **Step 4: 运行测试，确认通过**

Run: `npx vitest run lib/memory/session.test.ts`
Expected: PASS（3 个测试全部通过）

- [ ] **Step 5: 提交**

```bash
git add lib/memory/session.ts lib/memory/session.test.ts
git commit -m "refactor: simplify SessionManager to messages-only, remove Redis Hash

ThesisContext interface retained for agent consumption but no longer
built from Redis. Context will be passed via request body instead."
```

---

## Chunk 2: 后端 API 路由改造 — 从 request body 读取上下文

### Task 2: 改造 planner 路由

**Files:**
- Modify: `app/api/planner/route.ts`

- [ ] **Step 1: 修改 planner 路由，从 request body 读取上下文**

```typescript
import { NextRequest, NextResponse } from 'next/server'
import { plannerAgent } from '@/lib/agents/planner'
import { SessionManager, ThesisContext } from '@/lib/memory/session'
import { llmRouter } from '@/lib/llm/router'

export async function POST(req: NextRequest) {
  try {
    const { message, sessionId, context: clientContext } = await req.json()

    if (!message || !sessionId) {
      return NextResponse.json(
        { error: 'message and sessionId required' },
        { status: 400 }
      )
    }

    const session = new SessionManager(sessionId)
    const messages = await session.getMessages()

    await session.addMessage({ role: 'user', content: message, timestamp: Date.now() })

    // 从前端传入的 context 组装 ThesisContext
    const context: ThesisContext = {
      thesis_title: clientContext?.thesis_title ?? '',
      research_question: clientContext?.research_question ?? '',
      outline: clientContext?.outline ?? {},
      references: clientContext?.references ?? [],
      progress: clientContext?.progress ?? {},
      messages,
    }

    const plan = await plannerAgent.plan(message, context)

    return NextResponse.json({
      ...plan,
      plannerModel: llmRouter.getModelId('planner'),
      fallbackModel: llmRouter.getFallbackModelId('planner'),
    })
  } catch (error) {
    console.error('Planner route failed:', error)
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'planner route failed',
        plannerModel: llmRouter.getModelId('planner'),
        fallbackModel: llmRouter.getFallbackModelId('planner'),
      },
      { status: 500 }
    )
  }
}
```

- [ ] **Step 2: 提交**

```bash
git add app/api/planner/route.ts
git commit -m "refactor: planner route reads context from request body"
```

### Task 3: 改造 topic 路由

**Files:**
- Modify: `app/api/skills/topic/route.ts`

- [ ] **Step 1: 移除 session.set() 调用，保留 addMessage**

topic 路由的 `onComplete` 中移除 `session.set('thesis_title')` 和 `session.set('research_question')`。`extractTopicFromText` 的返回值仍通过 SSE done event 传回前端。

```typescript
// onComplete 中的变更：
async onComplete(fullText) {
  const { confirmed_title, research_question } = extractTopicFromText(fullText)
  const assistantText = fullText.trim()

  if (userMessage) {
    await session.addMessage({ role: 'user', content: userMessage, timestamp: Date.now() })
  }
  if (assistantText) {
    await session.addMessage({ role: 'assistant', content: assistantText, timestamp: Date.now() })
  }

  // 不再写入 Redis Hash，仅通过 SSE done event 返回给前端
  return { confirmed_title, research_question }
},
```

同时移除 `getContext()` 调用，改为 `getMessages()`：

```typescript
const session = new SessionManager(sessionId)
const messages = await session.getMessages()
const topicInputWithHistory: TopicInput = {
  ...topicInput,
  conversation_history: buildConversationHistory(messages),
}
```

- [ ] **Step 2: 提交**

```bash
git add app/api/skills/topic/route.ts
git commit -m "refactor: topic route removes Redis Hash writes, uses getMessages()"
```

### Task 4: 改造 outline 路由

**Files:**
- Modify: `app/api/skills/outline/route.ts`

- [ ] **Step 1: 从 request body 读取上下文，移除 session.set()**

```typescript
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { sessionId, userMessage } = body

    if (!sessionId) {
      return NextResponse.json({ error: 'sessionId required' }, { status: 400 })
    }

    const session = new SessionManager(sessionId)

    // 从 request body 读取，不再从 Redis Hash
    const thesisTitle = body.thesis_title ?? ''
    const researchQuestion = body.research_question ?? ''
    const references = body.references ?? []

    const prompt = buildOutlinePrompt({ thesis_title: thesisTitle, research_question: researchQuestion, references })

    return createSSEStream({
      models: [llmRouter.getModelId('outline'), llmRouter.getFallbackModelId('outline')],
      messages: [{ role: 'user', content: prompt }],
      maxTokens: 4000,
      enableThinking: true,
      timeoutMs: 120000,
      async onComplete(fullText) {
        const assistantText = fullText.trim()
        if (userMessage) {
          await session.addMessage({ role: 'user', content: userMessage as string, timestamp: Date.now() })
        }
        if (assistantText) {
          await session.addMessage({ role: 'assistant', content: assistantText, timestamp: Date.now() })
        }

        try {
          const result = parseOutlineResult(fullText)
          // 不再 session.set('outline_json')，通过 SSE done event 返回
          return { outline: result }
        } catch (err) {
          console.error('[outline] parse failed:', err instanceof Error ? err.message : err)
          return { parseError: '大纲 JSON 解析失败，请重试' }
        }
      },
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'outline skill failed'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
```

- [ ] **Step 2: 提交**

```bash
git add app/api/skills/outline/route.ts
git commit -m "refactor: outline route reads context from request body, removes Hash write"
```

### Task 5: 改造 reference 路由

**Files:**
- Modify: `app/api/skills/reference/route.ts`

- [ ] **Step 1: 从 request body 读取上下文，移除 session.set()**

```typescript
export async function POST(req: NextRequest) {
  const { sessionId, input, userMessage, thesis_title, research_question } = await req.json()

  if (!sessionId) {
    return NextResponse.json({ error: 'sessionId required' }, { status: 400 })
  }

  const session = new SessionManager(sessionId)

  const userQuery = (input?.query as string) ?? ''
  // 从 request body 读取，不再从 Redis Hash
  const thesisTitle = thesis_title || userQuery
  const researchQuestion = research_question || userQuery
  const uploadedRefs: Reference[] = Array.isArray(input?.uploaded_refs) ? input.uploaded_refs : []

  const prompt = buildReferencePrompt({ thesis_title: thesisTitle, research_question: researchQuestion })

  return createSSEStream({
    // ... 模型配置不变 ...
    async onComplete(fullText) {
      // ... addMessage 不变 ...

      const prelimResult = parseReferenceResult(fullText, []) as { _englishKeywords?: string[] }
      const keywords = prelimResult._englishKeywords ?? []
      const query = keywords.length > 0
        ? keywords.slice(0, 3).join(' ')
        : (thesisTitle || userQuery || 'academic research')

      const [oalexRefs, ssRefs] = await Promise.all([
        searchOpenAlex(query, 15).catch(() => [] as Reference[]),
        searchSemanticScholar(query).catch(() => [] as Reference[]),
      ])

      const apiRefs = deduplicateRefs([...oalexRefs, ...ssRefs])
      const result = parseReferenceResult(fullText, [...apiRefs, ...uploadedRefs])
      // 不再 session.set('references')，通过 SSE done event 返回
      return { result }
    },
  })
}
```

- [ ] **Step 2: 提交**

```bash
git add app/api/skills/reference/route.ts
git commit -m "refactor: reference route reads context from request body, removes Hash write"
```

### Task 6: 改造 write 路由

**Files:**
- Modify: `app/api/skills/write/route.ts`

- [ ] **Step 1: 从 request body 读取上下文，移除 session.set()**

```typescript
export async function POST(req: NextRequest) {
  try {
    const { sessionId, section_id, section_title, notes, thesis_title, references } = await req.json()

    if (!sessionId || !section_id) {
      return NextResponse.json({ error: 'sessionId and section_id required' }, { status: 400 })
    }

    const session = new SessionManager(sessionId)

    // 不再从 Redis Hash 读取，也不再写入 progress
    const prompt = buildWritePrompt({
      section_id,
      section_title,
      notes,
      thesis_title: thesis_title ?? '',
      references: references ?? [],
    })

    return createSSEStream({
      models: [llmRouter.getModelId('write'), llmRouter.getFallbackModelId('write')],
      messages: [{ role: 'user', content: prompt }],
      maxTokens: 3000,
      enableThinking: true,
      timeoutMs: 120000,
      async onComplete(fullText) {
        const assistantText = fullText.trim()
        if (assistantText) {
          await session.addMessage({ role: 'assistant', content: assistantText, timestamp: Date.now() })
        }
        // progress 状态完全由前端管理
        return { section_id }
      },
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'write skill failed'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
```

- [ ] **Step 2: 提交**

```bash
git add app/api/skills/write/route.ts
git commit -m "refactor: write route reads context from request body, removes Hash read/write"
```

### Task 7: 改造 chat 路由

**Files:**
- Modify: `app/api/skills/chat/route.ts`

- [ ] **Step 1: 从 request body 读取上下文**

```typescript
export async function POST(req: NextRequest) {
  const { sessionId, input, instruction, context: clientContext } = await req.json()

  if (!sessionId) {
    return NextResponse.json({ error: 'sessionId required' }, { status: 400 })
  }

  const userMessage = (typeof input === 'string' ? input : input?.message ?? input?.query ?? '') as string
  if (!userMessage.trim()) {
    return NextResponse.json({ error: 'input message required' }, { status: 400 })
  }

  const session = new SessionManager(sessionId)
  await session.addMessage({ role: 'user', content: userMessage, timestamp: Date.now() })
  const messages = await session.getMessages()

  // 从 request body 组装上下文
  const context: ThesisContext = {
    thesis_title: clientContext?.thesis_title ?? '',
    research_question: clientContext?.research_question ?? '',
    outline: clientContext?.outline ?? {},
    references: clientContext?.references ?? [],
    progress: clientContext?.progress ?? {},
    messages,
  }

  const systemPrompt = buildChatSystemPrompt(context, typeof instruction === 'string' ? instruction : undefined)

  const chatMessages: Array<{ role: string; content: string }> = [
    { role: 'system', content: systemPrompt },
    ...context.messages.map(m => ({ role: m.role, content: m.content })),
  ]

  return createSSEStream({
    models: [llmRouter.getModelId('chat'), llmRouter.getFallbackModelId('chat')],
    messages: chatMessages,
    maxTokens: 2000,
    enableThinking: true,
    timeoutMs: 120000,
    async onComplete(fullText) {
      const assistantText = fullText.trim()
      if (assistantText.length > 0) {
        await session.addMessage({ role: 'assistant', content: assistantText, timestamp: Date.now() })
      }
      return {}
    },
  })
}
```

- [ ] **Step 2: 提交**

```bash
git add app/api/skills/chat/route.ts
git commit -m "refactor: chat route reads context from request body"
```

### Task 8: 改造 export 路由

**Files:**
- Modify: `app/api/export/route.ts`

- [ ] **Step 1: 从 request body 读取 thesis_title，移除 SessionManager 依赖**

```typescript
import { NextRequest, NextResponse } from 'next/server'
import { buildDocxBuffer, ThesisDocument, ChapterContent } from '@/lib/export/document'

export async function POST(req: NextRequest) {
  const { format, chapters_content, thesis_title } = await req.json()

  const thesis: ThesisDocument = {
    title: thesis_title || '毕业论文',
    chapters: (chapters_content ?? []).map((c: ChapterContent) => ({
      title: c.title,
      content: c.content,
    })),
  }

  if (format === 'docx') {
    const buffer = await buildDocxBuffer(thesis)
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(thesis.title)}.docx"`,
      },
    })
  }

  if (format === 'markdown') {
    const md = thesis.chapters
      .map(c => `# ${c.title}\n\n${c.content}`)
      .join('\n\n---\n\n')
    return new NextResponse(md, {
      headers: {
        'Content-Type': 'text/markdown',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(thesis.title)}.md"`,
      },
    })
  }

  return NextResponse.json({ error: 'format must be docx or markdown' }, { status: 400 })
}
```

注意：export 路由不再需要 `sessionId`，也不再依赖 `SessionManager`。

- [ ] **Step 2: 提交**

```bash
git add app/api/export/route.ts
git commit -m "refactor: export route reads thesis_title from request body, removes SessionManager"
```

### Task 9: 改造 session DELETE 路由（如有）

**Files:**
- Modify: `app/api/session/route.ts`（如存在）

- [ ] **Step 1: 检查 session DELETE 路由是否存在，更新 destroy() 调用**

`SessionManager.destroy()` 已更新为只删除 messages key。如果 DELETE 路由存在，无需修改（调用 `session.destroy()` 仍然正常工作）。

- [ ] **Step 2: 提交（如有变更）**

---

## Chunk 3: 前端改造 — 传递上下文到 API 请求

### Task 10: 新增 researchQuestion 前端状态

**Files:**
- Modify: `app/(web)/thesis/[id]/components/WorkspaceShell.tsx`

- [ ] **Step 1: 添加 researchQuestion 状态**

在 `WorkspaceShell` 组件中，紧跟 `thesisTitle` 后添加：

```typescript
const [researchQuestion, setResearchQuestion] = useState('')
```

- [ ] **Step 2: 在 topic onComplete 回调中设置 researchQuestion**

在 `runPlannerTask` 的 `case 'topic'` 分支中，`onDone` 回调里补充：

```typescript
case 'topic': {
  // ...existing code...
  return runStreamingSkill(
    '/api/skills/topic',
    { sessionId, input: topicInput, userMessage },
    (fields, textContent) => {
      const extractedTitle = (fields.confirmed_title as string) ?? ''
      if (extractedTitle) {
        setThesisTitle(extractedTitle)
      } else {
        const titleMatch = textContent.match(/最终推荐题目[：:]\s*【?(.+?)】?\s*(?:\n|$)/)
        const title = (titleMatch?.[1] ?? '').trim()
        if (title) setThesisTitle(title)
      }
      // 新增：设置 researchQuestion
      const extractedRQ = (fields.research_question as string) ?? ''
      if (extractedRQ) {
        setResearchQuestion(extractedRQ)
      }
    },
  )
}
```

- [ ] **Step 3: 提交**

```bash
git add app/(web)/thesis/[id]/components/WorkspaceShell.tsx
git commit -m "feat: add researchQuestion state to WorkspaceShell"
```

### Task 11: 构建前端上下文辅助函数 + 改造 API 调用

**Files:**
- Modify: `app/(web)/thesis/[id]/components/WorkspaceShell.tsx`

- [ ] **Step 1: 在 WorkspaceShell 中添加 buildClientContext 辅助函数**

在状态声明之后添加：

```typescript
// 构建传递给后端的论文上下文
const buildClientContext = useCallback(() => ({
  thesis_title: thesisTitle === '未命名论文' ? '' : thesisTitle,
  research_question: researchQuestion,
  outline: outline.length > 0 ? { chapters: outline } : {},
  references,
  progress,
}), [thesisTitle, researchQuestion, outline, references, progress])
```

- [ ] **Step 2: 改造 handleSend 中的 planner 调用**

```typescript
// 原来：
body: JSON.stringify({ message: planningMessage, sessionId }),

// 改为：
body: JSON.stringify({ message: planningMessage, sessionId, context: buildClientContext() }),
```

- [ ] **Step 3: 改造 runPlannerTask 中各 skill 的调用**

**outline:**
```typescript
// 原来：
{ sessionId, userMessage }

// 改为：
{
  sessionId,
  userMessage,
  thesis_title: thesisTitle === '未命名论文' ? '' : thesisTitle,
  research_question: researchQuestion,
  references,
}
```

**reference:**
```typescript
// 原来：
{ sessionId, input: task.input, userMessage }

// 改为：
{
  sessionId,
  input: task.input,
  userMessage,
  thesis_title: thesisTitle === '未命名论文' ? '' : thesisTitle,
  research_question: researchQuestion,
}
```

**write (runWriteForSection):**
```typescript
// 原来：
body: JSON.stringify({
  sessionId,
  section_id: section.id,
  section_title: section.title,
  notes: section.notes,
}),

// 改为：
body: JSON.stringify({
  sessionId,
  section_id: section.id,
  section_title: section.title,
  notes: section.notes,
  thesis_title: thesisTitle === '未命名论文' ? '' : thesisTitle,
  references,
}),
```

**chat:**
```typescript
// 原来：
const body: Record<string, unknown> = { sessionId, input: chatInput }

// 改为：
const body: Record<string, unknown> = { sessionId, input: chatInput, context: buildClientContext() }
```

**export:**
```typescript
// 原来：
body: JSON.stringify({ sessionId, format, chapters_content: payload }),

// 改为：
body: JSON.stringify({ format, chapters_content: payload, thesis_title: thesisTitle }),
```

- [ ] **Step 4: 更新 runWriteForSection 的 useCallback 依赖数组**

在 `runWriteForSection` 的依赖数组中添加 `thesisTitle` 和 `references`。

- [ ] **Step 5: 提交**

```bash
git add app/(web)/thesis/[id]/components/WorkspaceShell.tsx
git commit -m "refactor: frontend passes context in all API request bodies"
```

---

## Chunk 4: 清理 + 全量验证

### Task 12: 清理未使用的导入和代码

**Files:**
- Modify: 各 route 文件

- [ ] **Step 1: 检查并清理各文件中不再需要的 import**

各路由文件中可能残留的无用导入：
- `outline/route.ts`: 移除 `getContext()` 的调用（已在 Task 4 处理）
- `reference/route.ts`: 移除 `getContext()` 的调用
- `export/route.ts`: 移除 `SessionManager` 导入
- `chat/route.ts`: 确保 `ThesisContext` 从正确位置导入

- [ ] **Step 2: 运行 lint 检查**

Run: `npm run lint`
Expected: PASS（无未使用的导入警告）

- [ ] **Step 3: 提交**

```bash
git add -A
git commit -m "chore: clean up unused imports after session refactor"
```

### Task 13: 运行全量测试

- [ ] **Step 1: 运行所有测试**

Run: `npm test`
Expected: 所有测试通过

- [ ] **Step 2: 手动冒烟测试（可选）**

如果有本地环境：
1. 启动 `npm run dev`
2. 新建会话 → 输入研究方向 → 确认 topic agent 返回标题
3. 生成大纲 → 确认 outline 正常
4. 生成某章节正文 → 确认 write 正常
5. 导出 docx → 确认文件名包含论文标题

- [ ] **Step 3: 最终提交（如有修复）**

---

## 设计决策记录

### 为什么选择前端驱动而不是保留 Hash 做 artifacts 缓存？

1. **页面刷新 = 新会话**：前端代码在 `useEffect` 中检测到 reload 会跳转到新 UUID。Redis Hash 中的数据永远不会被"恢复"到前端，它是 write-only 的。
2. **消除双写**：当前 topic agent 的输出同时写入 Redis Hash 和通过 SSE 返回前端，两份数据必须保持同步。消除 Hash 后只有一条数据流。
3. **progress 的 race condition**：`session.set('progress', {...context.progress, [id]: 'done'})` 是非原子的 read-modify-write，并发 write 任务会丢失更新。前端的 `setProgress(prev => ({...prev, [id]: 'done'}))` 用 React 的 functional update 天然避免了这个问题。
4. **export 路由的简化**：不再需要 sessionId，也不再依赖 Redis，纯函数处理。

### 为什么保留 Redis messages？

1. **跨路由一致性**：planner 写入 user message → skill 路由读取完整历史。如果改为前端传递，需要在 planner 响应后、skill 调用前更新前端消息列表，增加时序复杂度。
2. **去重和滚动窗口**：Redis 端的 `addMessage` 有去重逻辑和 `ltrim` 滚动窗口，前端不适合承担这个责任。
3. **token 控制**：20 条消息的硬上限在后端强制执行，避免前端意外传入过长历史。
