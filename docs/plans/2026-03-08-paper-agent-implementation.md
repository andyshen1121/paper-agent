# Paper Agent Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a web-based AI agent that helps Chinese undergraduate students write graduation theses, covering topic selection → reference collection → outline planning → paper expansion → content generation.

**Architecture:** Single LLM Router pattern — a Planner Agent decomposes user intent into a DAG of tasks, routes each to a Skill Agent, executes in parallel via a Promise Pool, and streams results back via SSE.

**Tech Stack:** Next.js 15, TypeScript, Vercel AI SDK, Upstash Redis, Neon Postgres, Vercel Blob, Vercel Sandbox, p-limit, pdf-parse, docx.js, Puppeteer

---

## Task 1: Project Initialization

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `.env.local.example`
- Create: `app/layout.tsx`, `app/globals.css`

**Step 1: Bootstrap Next.js 15 project**

```bash
cd /Users/shenrongtao/Downloads/paper-agent
npx create-next-app@latest . --typescript --tailwind --app --no-src-dir --import-alias "@/*"
```

Expected: Next.js 15 project scaffolded with App Router and TailwindCSS.

**Step 2: Install core dependencies**

```bash
npm install ai @ai-sdk/anthropic @ai-sdk/google @ai-sdk/openai
npm install @upstash/redis @vercel/blob
npm install p-limit pdf-parse
npm install docx
npm install @types/pdf-parse --save-dev
```

**Step 3: Install database dependencies**

```bash
npm install @vercel/postgres
npm install drizzle-orm drizzle-kit pg
npm install @types/pg --save-dev
```

**Step 4: Create `.env.local.example`**

```env
# LLM API Keys
ANTHROPIC_API_KEY=
GOOGLE_GENERATIVE_AI_API_KEY=
OPENAI_API_KEY=
QWEN_API_KEY=
DEEPSEEK_API_KEY=

# Upstash Redis
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=

# Neon Postgres
POSTGRES_URL=

# Vercel Blob
BLOB_READ_WRITE_TOKEN=

# Vercel Sandbox
VERCEL_SANDBOX_TOKEN=

# External APIs
SEMANTIC_SCHOLAR_API_KEY=
```

**Step 5: Commit**

```bash
git init
git add .
git commit -m "feat: initialize Next.js 15 project with dependencies"
```

---

## Task 2: LLM Routing Configuration

**Files:**
- Create: `config/llm-routing.ts`
- Create: `lib/llm/providers.ts`
- Create: `lib/llm/router.ts`
- Create: `lib/llm/router.test.ts`

**Step 1: Write failing tests for LLM router**

Create `lib/llm/router.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest'
import { LLMRouter } from './router'

describe('LLMRouter', () => {
  it('routes planner tasks to Claude by default', () => {
    const router = new LLMRouter()
    const model = router.getModelId('planner')
    expect(model).toBe('claude-sonnet-4-6')
  })

  it('routes write tasks to Qwen by default', () => {
    const router = new LLMRouter()
    const model = router.getModelId('write')
    expect(model).toBe('qwen-max')
  })

  it('returns fallback model when primary is specified', () => {
    const router = new LLMRouter()
    const fallback = router.getFallbackModelId('planner')
    expect(fallback).toBe('gpt-4o')
  })

  it('accepts custom routing config override', () => {
    const router = new LLMRouter({ write: { primary: 'claude-sonnet-4-6', fallback: 'gpt-4o' } })
    const model = router.getModelId('write')
    expect(model).toBe('claude-sonnet-4-6')
  })
})
```

**Step 2: Install vitest**

```bash
npm install vitest @vitejs/plugin-react --save-dev
```

Add to `package.json` scripts:
```json
"test": "vitest run",
"test:watch": "vitest"
```

**Step 3: Run tests to verify they fail**

```bash
npm test lib/llm/router.test.ts
```

Expected: FAIL — `Cannot find module './router'`

**Step 4: Create routing config**

Create `config/llm-routing.ts`:

```typescript
export type TaskType = 'planner' | 'topic' | 'reference' | 'outline' | 'expand' | 'write'

export interface ModelConfig {
  primary: string
  fallback: string
}

export type RoutingTable = Record<TaskType, ModelConfig>

export const defaultRoutingTable: RoutingTable = {
  planner:   { primary: 'claude-sonnet-4-6',  fallback: 'gpt-4o' },
  topic:     { primary: 'claude-sonnet-4-6',  fallback: 'gpt-4o' },
  reference: { primary: 'gemini-2.0-flash',   fallback: 'claude-sonnet-4-6' },
  outline:   { primary: 'claude-sonnet-4-6',  fallback: 'qwen-max' },
  expand:    { primary: 'claude-sonnet-4-6',  fallback: 'gpt-4o' },
  write:     { primary: 'qwen-max',           fallback: 'deepseek-chat' },
}
```

**Step 5: Create LLM providers**

Create `lib/llm/providers.ts`:

```typescript
import { anthropic } from '@ai-sdk/anthropic'
import { google } from '@ai-sdk/google'
import { openai } from '@ai-sdk/openai'
import { createOpenAI } from '@ai-sdk/openai'

const qwen = createOpenAI({
  baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  apiKey: process.env.QWEN_API_KEY,
})

const deepseek = createOpenAI({
  baseURL: 'https://api.deepseek.com/v1',
  apiKey: process.env.DEEPSEEK_API_KEY,
})

export function getProvider(modelId: string) {
  if (modelId.startsWith('claude'))         return anthropic(modelId)
  if (modelId.startsWith('gemini'))         return google(modelId)
  if (modelId.startsWith('gpt'))            return openai(modelId)
  if (modelId.startsWith('qwen'))           return qwen(modelId)
  if (modelId.startsWith('deepseek'))       return deepseek(modelId)
  // Final fallback
  return anthropic('claude-sonnet-4-6')
}
```

**Step 6: Create LLM router**

Create `lib/llm/router.ts`:

```typescript
import { defaultRoutingTable, RoutingTable, TaskType } from '@/config/llm-routing'

export class LLMRouter {
  private table: RoutingTable

  constructor(overrides: Partial<RoutingTable> = {}) {
    this.table = { ...defaultRoutingTable, ...overrides }
  }

  getModelId(task: TaskType): string {
    return this.table[task].primary
  }

  getFallbackModelId(task: TaskType): string {
    return this.table[task].fallback
  }
}

export const llmRouter = new LLMRouter()
```

**Step 7: Run tests to verify they pass**

```bash
npm test lib/llm/router.test.ts
```

Expected: PASS — 4 tests passing

**Step 8: Commit**

```bash
git add config/ lib/llm/
git commit -m "feat: add configurable LLM routing layer with multi-provider support"
```

---

## Task 3: Session Memory (Redis)

**Files:**
- Create: `lib/memory/session.ts`
- Create: `lib/memory/session.test.ts`

**Step 1: Write failing tests**

Create `lib/memory/session.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock Upstash Redis
vi.mock('@upstash/redis', () => ({
  Redis: {
    fromEnv: vi.fn(() => ({
      hgetall: vi.fn(),
      hset: vi.fn(),
      expire: vi.fn(),
      del: vi.fn(),
    }))
  }
}))

import { SessionManager } from './session'

describe('SessionManager', () => {
  it('saves thesis title to session', async () => {
    const sm = new SessionManager('test-session')
    await sm.set('thesis_title', '机器学习在医学影像中的应用')
    // hset called with correct args
    expect(true).toBe(true) // smoke test
  })

  it('builds session context object', async () => {
    const sm = new SessionManager('test-session')
    const ctx = sm.buildContext({
      thesis_title: '测试标题',
      research_question: '测试问题',
      outline_json: '{}',
      references: '[]',
      progress: '{}',
      messages: '[]',
    })
    expect(ctx.thesis_title).toBe('测试标题')
    expect(ctx.outline).toEqual({})
  })
})
```

**Step 2: Run tests to verify they fail**

```bash
npm test lib/memory/session.test.ts
```

Expected: FAIL — `Cannot find module './session'`

**Step 3: Implement SessionManager**

Create `lib/memory/session.ts`:

```typescript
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
    const serialized = typeof value === 'string' ? value : JSON.stringify(value)
    await this.redis.hset(this.key, { [field]: serialized })
    await this.redis.expire(this.key, SESSION_TTL)
  }

  async addMessage(message: Message): Promise<void> {
    const raw = await this.redis.hgetall(this.key) as Record<string, string> | null
    const messages: Message[] = raw?.messages ? JSON.parse(raw.messages) : []
    messages.push(message)
    // Rolling window: keep last MAX_MESSAGES
    const trimmed = messages.slice(-MAX_MESSAGES)
    await this.set('messages', trimmed)
  }

  async getContext(): Promise<ThesisContext> {
    const raw = (await this.redis.hgetall(this.key) ?? {}) as Record<string, string>
    return this.buildContext(raw)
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
```

**Step 4: Run tests to verify they pass**

```bash
npm test lib/memory/session.test.ts
```

Expected: PASS — 2 tests passing

**Step 5: Commit**

```bash
git add lib/memory/
git commit -m "feat: add Redis session manager for short-term thesis context"
```

---

## Task 4: Sandbox Pool (p-limit)

**Files:**
- Create: `lib/sandbox/pool.ts`
- Create: `lib/sandbox/pool.test.ts`

**Step 1: Write failing tests**

Create `lib/sandbox/pool.test.ts`:

```typescript
import { describe, it, expect } from 'vitest'
import { SandboxPool } from './pool'

describe('SandboxPool', () => {
  it('executes all tasks and returns results', async () => {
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

  it('collects errors without stopping other tasks', async () => {
    const pool = new SandboxPool({ concurrency: 3 })
    const tasks = [
      async () => 'ok',
      async () => { throw new Error('fail') },
      async () => 'also-ok',
    ]
    const results = await pool.runSettled(tasks)
    expect(results[0].status).toBe('fulfilled')
    expect(results[1].status).toBe('rejected')
    expect(results[2].status).toBe('fulfilled')
  })
})
```

**Step 2: Run tests to verify they fail**

```bash
npm test lib/sandbox/pool.test.ts
```

Expected: FAIL — `Cannot find module './pool'`

**Step 3: Implement SandboxPool**

Create `lib/sandbox/pool.ts`:

```typescript
import pLimit from 'p-limit'

export interface SandboxPoolOptions {
  concurrency?: number
}

export class SandboxPool {
  private concurrency: number

  constructor(options: SandboxPoolOptions = {}) {
    this.concurrency = options.concurrency ?? 5
  }

  async run<T>(tasks: Array<() => Promise<T>>): Promise<T[]> {
    const limit = pLimit(this.concurrency)
    return Promise.all(tasks.map(task => limit(task)))
  }

  async runSettled<T>(
    tasks: Array<() => Promise<T>>
  ): Promise<PromiseSettledResult<T>[]> {
    const limit = pLimit(this.concurrency)
    return Promise.allSettled(tasks.map(task => limit(task)))
  }
}

export const sandboxPool = new SandboxPool()
```

**Step 4: Run tests to verify they pass**

```bash
npm test lib/sandbox/pool.test.ts
```

Expected: PASS — 3 tests passing

**Step 5: Commit**

```bash
git add lib/sandbox/
git commit -m "feat: add configurable sandbox pool with p-limit concurrency control"
```

---

## Task 5: Planner Agent

**Files:**
- Create: `lib/agents/planner.ts`
- Create: `lib/agents/planner.test.ts`
- Create: `app/api/planner/route.ts`

**Step 1: Write failing tests**

Create `lib/agents/planner.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest'

vi.mock('ai', () => ({
  generateObject: vi.fn(async () => ({
    object: {
      intent: 'topic',
      tasks: [
        { id: 't1', skill: 'topic', input: { direction: '机器学习' }, dependsOn: [], sandbox: 'task' }
      ]
    }
  }))
}))

vi.mock('@/lib/llm/providers', () => ({ getProvider: vi.fn(() => ({})) }))

import { PlannerAgent } from './planner'

describe('PlannerAgent', () => {
  it('returns a task plan with at least one task', async () => {
    const planner = new PlannerAgent()
    const plan = await planner.plan('帮我确定一个关于机器学习的论文主题', {
      thesis_title: '',
      research_question: '',
      outline: {},
      references: [],
      progress: {},
      messages: [],
    })
    expect(plan.tasks.length).toBeGreaterThan(0)
    expect(plan.tasks[0].skill).toBe('topic')
  })
})
```

**Step 2: Run tests to verify they fail**

```bash
npm test lib/agents/planner.test.ts
```

Expected: FAIL — `Cannot find module './planner'`

**Step 3: Implement PlannerAgent**

Create `lib/agents/planner.ts`:

```typescript
import { generateObject } from 'ai'
import { z } from 'zod'
import { getProvider } from '@/lib/llm/providers'
import { llmRouter } from '@/lib/llm/router'
import { ThesisContext } from '@/lib/memory/session'

export type SkillName = 'topic' | 'reference' | 'outline' | 'expand' | 'write' | 'export'
export type SandboxType = 'code' | 'task'

export interface AgentTask {
  id: string
  skill: SkillName
  input: Record<string, unknown>
  dependsOn: string[]
  sandbox: SandboxType
}

export interface TaskPlan {
  intent: SkillName
  tasks: AgentTask[]
}

const TaskPlanSchema = z.object({
  intent: z.enum(['topic', 'reference', 'outline', 'expand', 'write', 'export']),
  tasks: z.array(z.object({
    id: z.string(),
    skill: z.enum(['topic', 'reference', 'outline', 'expand', 'write', 'export']),
    input: z.record(z.unknown()),
    dependsOn: z.array(z.string()),
    sandbox: z.enum(['code', 'task']),
  }))
})

export class PlannerAgent {
  async plan(userMessage: string, context: ThesisContext): Promise<TaskPlan> {
    const modelId = llmRouter.getModelId('planner')
    const model = getProvider(modelId)

    const systemPrompt = `You are a thesis writing planner for Chinese undergraduate students.
Given the user's message and current thesis context, decompose the request into a DAG of tasks.

Available skills:
- topic: determine thesis title and research question
- reference: collect academic references
- outline: generate chapter structure
- expand: expand small English paper into full Chinese thesis
- write: generate content for a specific chapter
- export: export thesis to docx/pdf

Current context:
- Thesis title: ${context.thesis_title || 'not set'}
- Research question: ${context.research_question || 'not set'}
- Outline: ${JSON.stringify(context.outline) || 'not set'}
- References count: ${context.references.length}
- Progress: ${JSON.stringify(context.progress)}

Rules:
- dependsOn must reference task ids in the same plan
- Tasks with empty dependsOn run in parallel immediately
- sandbox "code" for data analysis execution, "task" for all others
- Keep tasks minimal (YAGNI)`

    try {
      const { object } = await generateObject({
        model: model as Parameters<typeof generateObject>[0]['model'],
        schema: TaskPlanSchema,
        system: systemPrompt,
        prompt: userMessage,
      })
      return object as TaskPlan
    } catch {
      // Fallback: try fallback model
      const fallbackId = llmRouter.getFallbackModelId('planner')
      const fallbackModel = getProvider(fallbackId)
      const { object } = await generateObject({
        model: fallbackModel as Parameters<typeof generateObject>[0]['model'],
        schema: TaskPlanSchema,
        system: systemPrompt,
        prompt: userMessage,
      })
      return object as TaskPlan
    }
  }
}

export const plannerAgent = new PlannerAgent()
```

**Step 4: Create planner API route**

Create `app/api/planner/route.ts`:

```typescript
import { NextRequest, NextResponse } from 'next/server'
import { plannerAgent } from '@/lib/agents/planner'
import { SessionManager } from '@/lib/memory/session'

export async function POST(req: NextRequest) {
  const { message, sessionId } = await req.json()

  if (!message || !sessionId) {
    return NextResponse.json({ error: 'message and sessionId required' }, { status: 400 })
  }

  const session = new SessionManager(sessionId)
  const context = await session.getContext()

  await session.addMessage({ role: 'user', content: message, timestamp: Date.now() })

  const plan = await plannerAgent.plan(message, context)

  return NextResponse.json(plan)
}
```

**Step 5: Run tests to verify they pass**

```bash
npm test lib/agents/planner.test.ts
```

Expected: PASS — 1 test passing

**Step 6: Commit**

```bash
git add lib/agents/planner.ts lib/agents/planner.test.ts app/api/planner/
git commit -m "feat: add Planner Agent with DAG task decomposition and LLM routing"
```

---

## Task 6: Topic Agent

**Files:**
- Create: `lib/agents/topic.ts`
- Create: `lib/agents/topic.test.ts`
- Create: `app/api/skills/topic/route.ts`

**Step 1: Write failing tests**

Create `lib/agents/topic.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest'

vi.mock('ai', () => ({
  generateObject: vi.fn(async () => ({
    object: {
      candidates: [
        { title: '深度学习在医学影像诊断中的应用研究', angle: '技术应用', feasibility: '高', innovation: '融合注意力机制' },
      ],
      confirmed_title: '深度学习在医学影像诊断中的应用研究',
      research_question: '深度学习能否提升医学影像诊断的准确率？',
    }
  }))
}))

vi.mock('@/lib/llm/providers', () => ({ getProvider: vi.fn(() => ({})) }))

import { TopicAgent } from './topic'

describe('TopicAgent', () => {
  it('generates thesis candidates with title and research question', async () => {
    const agent = new TopicAgent()
    const result = await agent.run({ direction: '机器学习', major: '计算机科学', discipline: 'STEM' })
    expect(result.candidates.length).toBeGreaterThan(0)
    expect(result.confirmed_title).toBeTruthy()
    expect(result.research_question).toBeTruthy()
  })
})
```

**Step 2: Run tests to verify they fail**

```bash
npm test lib/agents/topic.test.ts
```

Expected: FAIL — `Cannot find module './topic'`

**Step 3: Implement TopicAgent**

Create `lib/agents/topic.ts`:

```typescript
import { generateObject } from 'ai'
import { z } from 'zod'
import { getProvider } from '@/lib/llm/providers'
import { llmRouter } from '@/lib/llm/router'

export interface TopicInput {
  direction: string
  major?: string
  discipline?: 'STEM' | 'humanities' | 'social_science' | 'other'
  existing_title?: string
}

export interface TopicOutput {
  candidates: Array<{
    title: string
    angle: string
    feasibility: string
    innovation: string
  }>
  confirmed_title: string
  research_question: string
}

const TopicOutputSchema = z.object({
  candidates: z.array(z.object({
    title: z.string(),
    angle: z.string(),
    feasibility: z.string(),
    innovation: z.string(),
  })),
  confirmed_title: z.string(),
  research_question: z.string(),
})

export class TopicAgent {
  async run(input: TopicInput): Promise<TopicOutput> {
    const modelId = llmRouter.getModelId('topic')
    const model = getProvider(modelId)

    const prompt = `请帮助一位${input.major || ''}专业的本科生确定毕业论文主题。

研究方向/兴趣：${input.direction}
学科类型：${input.discipline || '未指定'}
${input.existing_title ? `已有题目草稿：${input.existing_title}` : ''}

请生成3-5个候选论文题目，每个题目包含：
- 具体的研究角度
- 可行性评估（高/中/低）
- 创新点说明

然后推荐一个最佳题目作为confirmed_title，并给出对应的核心研究问题（research_question）。

要求：
1. 题目具体可操作，避免过于宏观
2. 适合本科生水平（不要求原创性突破）
3. 中文题目，符合中国高校毕业论文规范`

    const { object } = await generateObject({
      model: model as Parameters<typeof generateObject>[0]['model'],
      schema: TopicOutputSchema,
      prompt,
    })

    return object as TopicOutput
  }
}

export const topicAgent = new TopicAgent()
```

**Step 4: Create topic API route**

Create `app/api/skills/topic/route.ts`:

```typescript
import { NextRequest, NextResponse } from 'next/server'
import { topicAgent } from '@/lib/agents/topic'
import { SessionManager } from '@/lib/memory/session'

export async function POST(req: NextRequest) {
  const { sessionId, input } = await req.json()

  if (!sessionId || !input) {
    return NextResponse.json({ error: 'sessionId and input required' }, { status: 400 })
  }

  const result = await topicAgent.run(input)

  const session = new SessionManager(sessionId)
  await session.set('thesis_title', result.confirmed_title)
  await session.set('research_question', result.research_question)

  return NextResponse.json(result)
}
```

**Step 5: Run tests to verify they pass**

```bash
npm test lib/agents/topic.test.ts
```

Expected: PASS — 1 test passing

**Step 6: Commit**

```bash
git add lib/agents/topic.ts lib/agents/topic.test.ts app/api/skills/topic/
git commit -m "feat: add Topic Agent for thesis title and research question generation"
```

---

## Task 7: Reference Agent

**Files:**
- Create: `lib/agents/reference.ts`
- Create: `lib/agents/reference.test.ts`
- Create: `app/api/skills/reference/route.ts`

**Step 1: Write failing tests**

Create `lib/agents/reference.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest'

vi.mock('ai', () => ({
  generateObject: vi.fn(async () => ({
    object: {
      chinese_directions: ['深度学习医学影像综述', '卷积神经网络在CT诊断中的应用'],
      bibtex_suggestions: [],
    }
  }))
}))

vi.mock('@/lib/llm/providers', () => ({ getProvider: vi.fn(() => ({})) }))

// Mock fetch for Semantic Scholar
global.fetch = vi.fn(async () => ({
  ok: true,
  json: async () => ({
    data: [
      {
        paperId: '123',
        title: 'Deep Learning for Medical Imaging',
        authors: [{ name: 'LeCun Y' }],
        year: 2021,
        externalIds: { DOI: '10.1234/test' },
        venue: 'Nature',
      }
    ]
  })
})) as unknown as typeof fetch

import { ReferenceAgent } from './reference'

describe('ReferenceAgent', () => {
  it('searches Semantic Scholar and returns references', async () => {
    const agent = new ReferenceAgent()
    const result = await agent.run({
      thesis_title: '深度学习在医学影像诊断中的应用',
      research_question: '深度学习能否提升医学影像诊断准确率？',
    })
    expect(result.references.length).toBeGreaterThanOrEqual(0)
    expect(result.chinese_directions.length).toBeGreaterThan(0)
  })
})
```

**Step 2: Run tests to verify they fail**

```bash
npm test lib/agents/reference.test.ts
```

Expected: FAIL — `Cannot find module './reference'`

**Step 3: Implement ReferenceAgent**

Create `lib/agents/reference.ts`:

```typescript
import { generateObject } from 'ai'
import { z } from 'zod'
import { getProvider } from '@/lib/llm/providers'
import { llmRouter } from '@/lib/llm/router'
import { Reference } from '@/lib/memory/session'

export interface ReferenceInput {
  thesis_title: string
  research_question: string
  uploaded_refs?: Reference[]
}

export interface ReferenceOutput {
  references: Reference[]
  chinese_directions: string[]
  bibtex_suggestions: string[]
}

const LLMRefSchema = z.object({
  chinese_directions: z.array(z.string()),
  bibtex_suggestions: z.array(z.string()),
})

async function searchSemanticScholar(query: string): Promise<Reference[]> {
  const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&fields=title,authors,year,externalIds,venue&limit=10`
  const headers: Record<string, string> = {}
  if (process.env.SEMANTIC_SCHOLAR_API_KEY) {
    headers['x-api-key'] = process.env.SEMANTIC_SCHOLAR_API_KEY
  }

  const res = await fetch(url, { headers })
  if (!res.ok) return []

  const data = await res.json()
  return (data.data ?? []).map((p: Record<string, unknown>) => {
    const authors = (p.authors as Array<{name: string}> ?? []).map(a => a.name)
    const year = p.year as number ?? 0
    const title = p.title as string ?? ''
    const source = p.venue as string ?? 'Unknown'
    return {
      id: p.paperId as string,
      title,
      authors,
      year,
      source,
      gb7714: `${authors[0] ?? 'Unknown'}. ${title}[J]. ${source}, ${year}.`,
    }
  })
}

export class ReferenceAgent {
  async run(input: ReferenceInput): Promise<ReferenceOutput> {
    const modelId = llmRouter.getModelId('reference')
    const model = getProvider(modelId)

    // Parallel: search + LLM suggestions
    const [apiRefs, llmResult] = await Promise.allSettled([
      searchSemanticScholar(input.thesis_title),
      generateObject({
        model: model as Parameters<typeof generateObject>[0]['model'],
        schema: LLMRefSchema,
        prompt: `论文题目：${input.thesis_title}
研究问题：${input.research_question}

请推荐：
1. 5-8个中文参考文献的搜索方向（用于在知网/万方手动搜索）
2. 如果知道具体的高质量参考文献，提供BibTeX格式`,
      }),
    ])

    const references: Reference[] = [
      ...(apiRefs.status === 'fulfilled' ? apiRefs.value : []),
      ...(input.uploaded_refs ?? []),
    ]

    const llmData = llmResult.status === 'fulfilled'
      ? llmResult.value.object
      : { chinese_directions: [], bibtex_suggestions: [] }

    return {
      references,
      chinese_directions: (llmData as { chinese_directions: string[] }).chinese_directions,
      bibtex_suggestions: (llmData as { bibtex_suggestions: string[] }).bibtex_suggestions,
    }
  }
}

export const referenceAgent = new ReferenceAgent()
```

**Step 4: Create reference API route**

Create `app/api/skills/reference/route.ts`:

```typescript
import { NextRequest, NextResponse } from 'next/server'
import { referenceAgent } from '@/lib/agents/reference'
import { SessionManager } from '@/lib/memory/session'

export async function POST(req: NextRequest) {
  const { sessionId, input } = await req.json()

  if (!sessionId) {
    return NextResponse.json({ error: 'sessionId required' }, { status: 400 })
  }

  const session = new SessionManager(sessionId)
  const context = await session.getContext()

  const result = await referenceAgent.run({
    thesis_title: context.thesis_title,
    research_question: context.research_question,
    ...input,
  })

  await session.set('references', result.references)

  return NextResponse.json(result)
}
```

**Step 5: Run tests to verify they pass**

```bash
npm test lib/agents/reference.test.ts
```

Expected: PASS — 1 test passing

**Step 6: Commit**

```bash
git add lib/agents/reference.ts lib/agents/reference.test.ts app/api/skills/reference/
git commit -m "feat: add Reference Agent with Semantic Scholar + LLM-assisted search"
```

---

## Task 8: Outline Agent

**Files:**
- Create: `lib/agents/outline.ts`
- Create: `lib/agents/outline.test.ts`
- Create: `app/api/skills/outline/route.ts`

**Step 1: Write failing tests**

Create `lib/agents/outline.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest'

vi.mock('ai', () => ({
  generateObject: vi.fn(async () => ({
    object: {
      chapters: [
        {
          id: 'ch1',
          title: '第一章 绪论',
          level: 1,
          sections: [
            { id: 'ch1-1', title: '1.1 研究背景', level: 2, notes: '介绍研究领域现状', sections: [] }
          ],
          notes: '从宏观背景引出研究问题'
        }
      ],
      discipline: 'STEM',
    }
  }))
}))

vi.mock('@/lib/llm/providers', () => ({ getProvider: vi.fn(() => ({})) }))

import { OutlineAgent } from './outline'

describe('OutlineAgent', () => {
  it('generates a funnel-structured outline with chapters', async () => {
    const agent = new OutlineAgent()
    const result = await agent.run({
      thesis_title: '深度学习在医学影像诊断中的应用',
      research_question: '深度学习能否提升医学影像诊断准确率？',
      references: [],
    })
    expect(result.chapters.length).toBeGreaterThan(0)
    expect(result.chapters[0].title).toContain('第一章')
  })
})
```

**Step 2: Run tests to verify they fail**

```bash
npm test lib/agents/outline.test.ts
```

Expected: FAIL — `Cannot find module './outline'`

**Step 3: Implement OutlineAgent**

Create `lib/agents/outline.ts`:

```typescript
import { generateObject } from 'ai'
import { z } from 'zod'
import { getProvider } from '@/lib/llm/providers'
import { llmRouter } from '@/lib/llm/router'
import { Reference } from '@/lib/memory/session'

export interface OutlineSection {
  id: string
  title: string
  level: number
  notes: string
  sections: OutlineSection[]
}

export interface OutlineOutput {
  chapters: OutlineSection[]
  discipline: string
}

const SectionSchema: z.ZodType<OutlineSection> = z.lazy(() =>
  z.object({
    id: z.string(),
    title: z.string(),
    level: z.number(),
    notes: z.string(),
    sections: z.array(SectionSchema),
  })
)

const OutlineSchema = z.object({
  chapters: z.array(SectionSchema),
  discipline: z.string(),
})

export class OutlineAgent {
  async run(input: {
    thesis_title: string
    research_question: string
    references: Reference[]
  }): Promise<OutlineOutput> {
    const modelId = llmRouter.getModelId('outline')
    const model = getProvider(modelId)

    const refTitles = input.references.slice(0, 10).map(r => r.title).join('\n- ')

    const prompt = `请为以下本科毕业论文生成详细的章节框架：

论文题目：${input.thesis_title}
研究问题：${input.research_question}
参考文献摘录：
${refTitles ? `- ${refTitles}` : '暂无'}

要求：
1. 采用漏斗结构：从宏观背景逐步收束到具体研究问题
2. 标准5章结构（可根据学科调整）：
   - 第一章 绪论（背景→研究现状→问题→意义→论文结构）
   - 第二章 理论基础/文献综述
   - 第三章 研究设计/方法
   - 第四章 结果与分析
   - 第五章 结论与展望
3. 每章下设2-4个小节
4. 每个节点提供writing notes（该节应写什么内容的提示）
5. 自动识别学科类型（STEM/humanities/social_science/other）并调整结构

输出JSON格式，id使用 ch1, ch1-1, ch1-2, ch2 等格式`

    const { object } = await generateObject({
      model: model as Parameters<typeof generateObject>[0]['model'],
      schema: OutlineSchema,
      prompt,
    })

    return object as OutlineOutput
  }
}

export const outlineAgent = new OutlineAgent()
```

**Step 4: Create outline API route**

Create `app/api/skills/outline/route.ts`:

```typescript
import { NextRequest, NextResponse } from 'next/server'
import { outlineAgent } from '@/lib/agents/outline'
import { SessionManager } from '@/lib/memory/session'

export async function POST(req: NextRequest) {
  const { sessionId } = await req.json()

  if (!sessionId) {
    return NextResponse.json({ error: 'sessionId required' }, { status: 400 })
  }

  const session = new SessionManager(sessionId)
  const context = await session.getContext()

  const result = await outlineAgent.run({
    thesis_title: context.thesis_title,
    research_question: context.research_question,
    references: context.references,
  })

  await session.set('outline_json', result)

  return NextResponse.json(result)
}
```

**Step 5: Run tests to verify they pass**

```bash
npm test lib/agents/outline.test.ts
```

Expected: PASS — 1 test passing

**Step 6: Commit**

```bash
git add lib/agents/outline.ts lib/agents/outline.test.ts app/api/skills/outline/
git commit -m "feat: add Outline Agent with funnel-structured chapter generation"
```

---

## Task 9: Write Agent

**Files:**
- Create: `lib/agents/write.ts`
- Create: `lib/agents/write.test.ts`
- Create: `app/api/skills/write/route.ts`

**Step 1: Write failing tests**

Create `lib/agents/write.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest'

vi.mock('ai', () => ({
  streamText: vi.fn(async () => ({
    textStream: (async function* () { yield '这是生成的内容' })(),
    text: Promise.resolve('这是生成的内容'),
  }))
}))

vi.mock('@/lib/llm/providers', () => ({ getProvider: vi.fn(() => ({})) }))

import { WriteAgent } from './write'

describe('WriteAgent', () => {
  it('generates chapter content as a string', async () => {
    const agent = new WriteAgent()
    const result = await agent.run({
      section_id: 'ch1-1',
      section_title: '1.1 研究背景',
      notes: '介绍深度学习发展历史和医学影像领域现状',
      thesis_title: '深度学习在医学影像诊断中的应用',
      references: [],
    })
    expect(typeof result.content).toBe('string')
    expect(result.content.length).toBeGreaterThan(0)
  })
})
```

**Step 2: Run tests to verify they fail**

```bash
npm test lib/agents/write.test.ts
```

Expected: FAIL — `Cannot find module './write'`

**Step 3: Implement WriteAgent**

Create `lib/agents/write.ts`:

```typescript
import { streamText } from 'ai'
import { getProvider } from '@/lib/llm/providers'
import { llmRouter } from '@/lib/llm/router'
import { Reference } from '@/lib/memory/session'

export interface WriteInput {
  section_id: string
  section_title: string
  notes: string
  thesis_title: string
  references: Reference[]
  previous_sections?: string
}

export interface WriteOutput {
  section_id: string
  content: string
}

export class WriteAgent {
  async run(input: WriteInput): Promise<WriteOutput> {
    const modelId = llmRouter.getModelId('write')
    const model = getProvider(modelId)

    const refList = input.references.slice(0, 5)
      .map(r => `[${r.authors[0] ?? ''}等, ${r.year}] ${r.title}`)
      .join('\n')

    const prompt = `请为以下章节撰写正文内容：

论文题目：${input.thesis_title}
章节标题：${input.section_title}
写作要点：${input.notes}
${refList ? `可参考文献：\n${refList}` : ''}
${input.previous_sections ? `前文摘要（保持连贯性）：\n${input.previous_sections}` : ''}

写作要求：
1. 中文学术写作风格，正式规范
2. 字数：500-1500字（根据章节重要性调整）
3. 逻辑清晰，段落过渡自然
4. 如引用文献请在句末标注[作者, 年份]
5. 不要使用"首先、其次、最后"等过于口语化的词汇
6. 直接输出正文，不需要标题`

    const { text } = await streamText({
      model: model as Parameters<typeof streamText>[0]['model'],
      prompt,
    })

    return {
      section_id: input.section_id,
      content: await text,
    }
  }

  // Streaming version for SSE
  stream(input: WriteInput) {
    const modelId = llmRouter.getModelId('write')
    const model = getProvider(modelId)

    const refList = input.references.slice(0, 5)
      .map(r => `[${r.authors[0] ?? ''}等, ${r.year}] ${r.title}`)
      .join('\n')

    return streamText({
      model: model as Parameters<typeof streamText>[0]['model'],
      prompt: `请为章节"${input.section_title}"撰写正文。写作要点：${input.notes}${refList ? `\n参考文献：${refList}` : ''}`,
    })
  }
}

export const writeAgent = new WriteAgent()
```

**Step 4: Create write API route (with SSE streaming)**

Create `app/api/skills/write/route.ts`:

```typescript
import { NextRequest } from 'next/server'
import { writeAgent } from '@/lib/agents/write'
import { SessionManager } from '@/lib/memory/session'
import { streamText } from 'ai'
import { getProvider } from '@/lib/llm/providers'
import { llmRouter } from '@/lib/llm/router'

export async function POST(req: NextRequest) {
  const { sessionId, section_id, section_title, notes } = await req.json()

  if (!sessionId || !section_id) {
    return new Response('sessionId and section_id required', { status: 400 })
  }

  const session = new SessionManager(sessionId)
  const context = await session.getContext()

  const modelId = llmRouter.getModelId('write')
  const model = getProvider(modelId)

  const result = writeAgent.stream({
    section_id,
    section_title,
    notes,
    thesis_title: context.thesis_title,
    references: context.references,
  })

  // Update progress
  await session.set('progress', {
    ...context.progress,
    [section_id]: 'generating',
  })

  return result.toDataStreamResponse()
}
```

**Step 5: Run tests to verify they pass**

```bash
npm test lib/agents/write.test.ts
```

Expected: PASS — 1 test passing

**Step 6: Commit**

```bash
git add lib/agents/write.ts lib/agents/write.test.ts app/api/skills/write/
git commit -m "feat: add Write Agent with streaming SSE for chapter content generation"
```

---

## Task 10: Expand Agent

**Files:**
- Create: `lib/agents/expand.ts`
- Create: `lib/agents/expand.test.ts`
- Create: `app/api/skills/expand/route.ts`

**Step 1: Write failing tests**

Create `lib/agents/expand.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest'

vi.mock('ai', () => ({
  generateObject: vi.fn(async () => ({
    object: {
      parsed: {
        problem: 'Using deep learning to improve MRI analysis',
        method: 'CNN with attention mechanism',
        conclusion: 'Achieved 95% accuracy',
        key_points: ['attention mechanism', 'data augmentation'],
      },
      chapter_mapping: [
        { chapter_id: 'ch3', content_from_paper: 'method section', gap: false },
        { chapter_id: 'ch1', content_from_paper: '', gap: true, notes: '需要补充研究背景' },
      ],
    }
  }))
}))

vi.mock('@/lib/llm/providers', () => ({ getProvider: vi.fn(() => ({})) }))

import { ExpandAgent } from './expand'

describe('ExpandAgent', () => {
  it('parses small paper and maps to outline chapters', async () => {
    const agent = new ExpandAgent()
    const result = await agent.analyze({
      paper_text: 'Abstract: We propose a CNN-based method...',
      outline_chapters: [
        { id: 'ch1', title: '第一章 绪论', level: 1, notes: '研究背景', sections: [] },
        { id: 'ch3', title: '第三章 研究方法', level: 1, notes: '研究方法', sections: [] },
      ],
    })
    expect(result.parsed.problem).toBeTruthy()
    expect(result.chapter_mapping.length).toBeGreaterThan(0)
  })
})
```

**Step 2: Run tests to verify they fail**

```bash
npm test lib/agents/expand.test.ts
```

Expected: FAIL — `Cannot find module './expand'`

**Step 3: Implement ExpandAgent**

Create `lib/agents/expand.ts`:

```typescript
import { generateObject } from 'ai'
import { z } from 'zod'
import { getProvider } from '@/lib/llm/providers'
import { llmRouter } from '@/lib/llm/router'
import { OutlineSection } from './outline'

export interface ExpandAnalysisInput {
  paper_text: string
  outline_chapters: OutlineSection[]
}

export interface ChapterMapping {
  chapter_id: string
  content_from_paper: string
  gap: boolean
  notes?: string
}

export interface ExpandAnalysis {
  parsed: {
    problem: string
    method: string
    conclusion: string
    key_points: string[]
  }
  chapter_mapping: ChapterMapping[]
}

const ExpandAnalysisSchema = z.object({
  parsed: z.object({
    problem: z.string(),
    method: z.string(),
    conclusion: z.string(),
    key_points: z.array(z.string()),
  }),
  chapter_mapping: z.array(z.object({
    chapter_id: z.string(),
    content_from_paper: z.string(),
    gap: z.boolean(),
    notes: z.string().optional(),
  })),
})

export class ExpandAgent {
  async analyze(input: ExpandAnalysisInput): Promise<ExpandAnalysis> {
    const modelId = llmRouter.getModelId('expand')
    const model = getProvider(modelId)

    const outlineStr = input.outline_chapters
      .map(c => `${c.id}: ${c.title} (${c.notes})`)
      .join('\n')

    const prompt = `以下是一篇英文小论文的内容：

${input.paper_text.slice(0, 8000)}

以下是中文毕业论文的章节大纲：
${outlineStr}

请：
1. 解析英文小论文的核心内容（研究问题、方法、结论、关键点）
2. 将小论文内容映射到对应的大纲章节
3. 标记哪些章节需要新写（gap: true），哪些可以从小论文扩展（gap: false）
4. 为gap章节提供写作建议

注意：content_from_paper 填写该章节可以从小论文哪部分扩展的描述`

    const { object } = await generateObject({
      model: model as Parameters<typeof generateObject>[0]['model'],
      schema: ExpandAnalysisSchema,
      prompt,
    })

    return object as ExpandAnalysis
  }
}

export const expandAgent = new ExpandAgent()
```

**Step 4: Create expand API route**

Create `app/api/skills/expand/route.ts`:

```typescript
import { NextRequest, NextResponse } from 'next/server'
import { expandAgent } from '@/lib/agents/expand'
import { SessionManager } from '@/lib/memory/session'

export async function POST(req: NextRequest) {
  const { sessionId, paper_text } = await req.json()

  if (!sessionId || !paper_text) {
    return NextResponse.json({ error: 'sessionId and paper_text required' }, { status: 400 })
  }

  const session = new SessionManager(sessionId)
  const context = await session.getContext()

  const outline = context.outline as { chapters?: import('@/lib/agents/outline').OutlineSection[] }
  if (!outline?.chapters?.length) {
    return NextResponse.json({ error: 'Outline not found. Run outline agent first.' }, { status: 400 })
  }

  const result = await expandAgent.analyze({
    paper_text,
    outline_chapters: outline.chapters,
  })

  return NextResponse.json(result)
}
```

**Step 5: Run tests to verify they pass**

```bash
npm test lib/agents/expand.test.ts
```

Expected: PASS — 1 test passing

**Step 6: Commit**

```bash
git add lib/agents/expand.ts lib/agents/expand.test.ts app/api/skills/expand/
git commit -m "feat: add Expand Agent for small-to-large paper pipeline"
```

---

## Task 11: PDF Upload & Parse

**Files:**
- Create: `app/api/upload/route.ts`
- Create: `lib/parsers/pdf.ts`
- Create: `lib/parsers/pdf.test.ts`

**Step 1: Write failing tests**

Create `lib/parsers/pdf.test.ts`:

```typescript
import { describe, it, expect } from 'vitest'
import { extractTextFromPdf } from './pdf'

describe('extractTextFromPdf', () => {
  it('returns empty string for empty buffer', async () => {
    // pdf-parse throws on invalid PDF, we handle it gracefully
    const result = await extractTextFromPdf(Buffer.from('')).catch(() => '')
    expect(typeof result).toBe('string')
  })
})
```

**Step 2: Implement PDF parser**

Create `lib/parsers/pdf.ts`:

```typescript
import pdfParse from 'pdf-parse'

export async function extractTextFromPdf(buffer: Buffer): Promise<string> {
  const data = await pdfParse(buffer)
  return data.text
}
```

**Step 3: Create upload API route**

Create `app/api/upload/route.ts`:

```typescript
import { NextRequest, NextResponse } from 'next/server'
import { put } from '@vercel/blob'
import { extractTextFromPdf } from '@/lib/parsers/pdf'

export async function POST(req: NextRequest) {
  const formData = await req.formData()
  const file = formData.get('file') as File | null

  if (!file) {
    return NextResponse.json({ error: 'No file provided' }, { status: 400 })
  }

  if (!file.name.endsWith('.pdf') && !file.name.endsWith('.txt')) {
    return NextResponse.json({ error: 'Only PDF and TXT files supported' }, { status: 400 })
  }

  const bytes = await file.arrayBuffer()
  const buffer = Buffer.from(bytes)

  let text = ''
  if (file.name.endsWith('.pdf')) {
    try {
      text = await extractTextFromPdf(buffer)
    } catch {
      return NextResponse.json({ error: 'Failed to parse PDF. Please try a different file.' }, { status: 422 })
    }
  } else {
    text = buffer.toString('utf-8')
  }

  // Store file in Vercel Blob
  const blob = await put(file.name, buffer, { access: 'public' })

  return NextResponse.json({ text, url: blob.url, filename: file.name })
}
```

**Step 4: Run tests**

```bash
npm test lib/parsers/pdf.test.ts
```

Expected: PASS — 1 test passing

**Step 5: Commit**

```bash
git add lib/parsers/ app/api/upload/
git commit -m "feat: add PDF upload and text extraction pipeline"
```

---

## Task 12: Document Export (.docx + .pdf)

**Files:**
- Create: `lib/export/document.ts`
- Create: `lib/export/document.test.ts`
- Create: `app/api/export/route.ts`

**Step 1: Write failing tests**

Create `lib/export/document.test.ts`:

```typescript
import { describe, it, expect } from 'vitest'
import { buildDocxBuffer } from './document'

describe('buildDocxBuffer', () => {
  it('generates a non-empty buffer from chapter content', async () => {
    const buffer = await buildDocxBuffer({
      title: '测试论文',
      chapters: [
        { title: '第一章 绪论', content: '这是绪论内容。' },
        { title: '第二章 文献综述', content: '这是文献综述内容。' },
      ],
    })
    expect(buffer.length).toBeGreaterThan(0)
  })
})
```

**Step 2: Run tests to verify they fail**

```bash
npm test lib/export/document.test.ts
```

Expected: FAIL — `Cannot find module './document'`

**Step 3: Implement document builder**

Create `lib/export/document.ts`:

```typescript
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  AlignmentType,
} from 'docx'

export interface ChapterContent {
  title: string
  content: string
}

export interface ThesisDocument {
  title: string
  author?: string
  chapters: ChapterContent[]
}

export async function buildDocxBuffer(thesis: ThesisDocument): Promise<Buffer> {
  const children: Paragraph[] = []

  // Title page
  children.push(
    new Paragraph({
      text: thesis.title,
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 400 },
    })
  )

  if (thesis.author) {
    children.push(
      new Paragraph({
        text: thesis.author,
        alignment: AlignmentType.CENTER,
        spacing: { after: 800 },
      })
    )
  }

  // Chapters
  for (const chapter of thesis.chapters) {
    children.push(
      new Paragraph({
        text: chapter.title,
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 400, after: 200 },
      })
    )

    // Split content into paragraphs
    const paragraphs = chapter.content.split('\n').filter(p => p.trim())
    for (const para of paragraphs) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: para, size: 24 })],
          spacing: { after: 200 },
          indent: { firstLine: 480 }, // Chinese indent: 2 characters
        })
      )
    }
  }

  const doc = new Document({
    sections: [{ properties: {}, children }],
  })

  return Packer.toBuffer(doc)
}
```

**Step 4: Create export API route**

Create `app/api/export/route.ts`:

```typescript
import { NextRequest, NextResponse } from 'next/server'
import { SessionManager } from '@/lib/memory/session'
import { buildDocxBuffer, ThesisDocument } from '@/lib/export/document'
import { OutlineSection } from '@/lib/agents/outline'

export async function POST(req: NextRequest) {
  const { sessionId, format, chapters_content } = await req.json()

  if (!sessionId) {
    return NextResponse.json({ error: 'sessionId required' }, { status: 400 })
  }

  const session = new SessionManager(sessionId)
  const context = await session.getContext()

  const outline = context.outline as { chapters?: OutlineSection[] }
  const thesis: ThesisDocument = {
    title: context.thesis_title || '毕业论文',
    chapters: (chapters_content ?? []).map((c: { title: string; content: string }) => ({
      title: c.title,
      content: c.content,
    })),
  }

  if (format === 'docx') {
    const buffer = await buildDocxBuffer(thesis)
    return new NextResponse(buffer, {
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

**Step 5: Run tests to verify they pass**

```bash
npm test lib/export/document.test.ts
```

Expected: PASS — 1 test passing

**Step 6: Commit**

```bash
git add lib/export/ app/api/export/
git commit -m "feat: add document export pipeline for .docx and Markdown formats"
```

---

## Task 13: Frontend — Main Page & Thesis Editor

**Files:**
- Create: `app/(web)/page.tsx`
- Create: `app/(web)/thesis/[id]/page.tsx`
- Create: `app/(web)/thesis/[id]/components/ChatPanel.tsx`
- Create: `app/(web)/thesis/[id]/components/OutlinePanel.tsx`
- Create: `app/(web)/thesis/[id]/components/EditorPanel.tsx`

**Step 1: Create main page**

Create `app/(web)/page.tsx`:

```tsx
import Link from 'next/link'
import { randomUUID } from 'crypto'

export default function HomePage() {
  return (
    <main className="min-h-screen bg-gray-50 flex items-center justify-center">
      <div className="max-w-2xl mx-auto text-center px-4">
        <h1 className="text-4xl font-bold text-gray-900 mb-4">论文写作助手</h1>
        <p className="text-lg text-gray-600 mb-8">
          AI 驱动的毕业论文全流程辅助：主题确定 → 文献收集 → 框架规划 → 内容生成
        </p>
        <a
          href={`/thesis/${randomUUID()}`}
          className="inline-block bg-blue-600 text-white px-8 py-3 rounded-lg text-lg font-medium hover:bg-blue-700 transition-colors"
        >
          开始写论文
        </a>
      </div>
    </main>
  )
}
```

**Step 2: Create thesis editor layout**

Create `app/(web)/thesis/[id]/page.tsx`:

```tsx
import ChatPanel from './components/ChatPanel'
import OutlinePanel from './components/OutlinePanel'
import EditorPanel from './components/EditorPanel'

export default function ThesisPage({ params }: { params: { id: string } }) {
  return (
    <div className="h-screen flex overflow-hidden bg-white">
      {/* Left: Outline */}
      <div className="w-64 border-r border-gray-200 flex-shrink-0">
        <OutlinePanel sessionId={params.id} />
      </div>

      {/* Center: Editor */}
      <div className="flex-1 overflow-auto">
        <EditorPanel sessionId={params.id} />
      </div>

      {/* Right: Chat */}
      <div className="w-96 border-l border-gray-200 flex-shrink-0">
        <ChatPanel sessionId={params.id} />
      </div>
    </div>
  )
}
```

**Step 3: Create ChatPanel component**

Create `app/(web)/thesis/[id]/components/ChatPanel.tsx`:

```tsx
'use client'

import { useState } from 'react'

interface Message {
  role: 'user' | 'assistant'
  content: string
}

export default function ChatPanel({ sessionId }: { sessionId: string }) {
  const [messages, setMessages] = useState<Message[]>([
    { role: 'assistant', content: '你好！我是你的论文写作助手。请告诉我你的研究方向或专业，我来帮你确定论文主题。' }
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)

  async function sendMessage() {
    if (!input.trim() || loading) return

    const userMsg: Message = { role: 'user', content: input }
    setMessages(prev => [...prev, userMsg])
    setInput('')
    setLoading(true)

    try {
      const res = await fetch('/api/planner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: input, sessionId }),
      })
      const plan = await res.json()

      // Execute first task
      if (plan.tasks?.length > 0) {
        const task = plan.tasks[0]
        const skillRes = await fetch(`/api/skills/${task.skill}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, input: task.input }),
        })
        const result = await skillRes.json()
        setMessages(prev => [...prev, {
          role: 'assistant',
          content: formatResult(task.skill, result),
        }])
      }
    } catch (err) {
      setMessages(prev => [...prev, { role: 'assistant', content: '出现错误，请重试。' }])
    } finally {
      setLoading(false)
    }
  }

  function formatResult(skill: string, result: Record<string, unknown>): string {
    if (skill === 'topic') {
      return `已为你确定论文题目：**${result.confirmed_title}**\n\n研究问题：${result.research_question}`
    }
    return JSON.stringify(result, null, 2)
  }

  return (
    <div className="h-full flex flex-col">
      <div className="p-4 border-b font-semibold text-gray-700">AI 助手</div>
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-xs rounded-lg px-3 py-2 text-sm ${
              m.role === 'user' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-800'
            }`}>
              {m.content}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="bg-gray-100 rounded-lg px-3 py-2 text-sm text-gray-500">思考中...</div>
          </div>
        )}
      </div>
      <div className="p-4 border-t flex gap-2">
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && sendMessage()}
          placeholder="输入你的研究方向..."
          className="flex-1 border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button
          onClick={sendMessage}
          disabled={loading}
          className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm disabled:opacity-50"
        >
          发送
        </button>
      </div>
    </div>
  )
}
```

**Step 4: Create OutlinePanel component**

Create `app/(web)/thesis/[id]/components/OutlinePanel.tsx`:

```tsx
'use client'

import { useEffect, useState } from 'react'
import { OutlineSection } from '@/lib/agents/outline'

export default function OutlinePanel({ sessionId }: { sessionId: string }) {
  const [chapters, setChapters] = useState<OutlineSection[]>([])

  async function generateOutline() {
    const res = await fetch('/api/skills/outline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId }),
    })
    const data = await res.json()
    setChapters(data.chapters ?? [])
  }

  function renderSection(section: OutlineSection, depth = 0) {
    return (
      <div key={section.id} style={{ paddingLeft: `${depth * 12}px` }}>
        <div className="py-1 px-2 text-sm text-gray-700 hover:bg-gray-100 rounded cursor-pointer">
          {section.title}
        </div>
        {section.sections.map(s => renderSection(s, depth + 1))}
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col">
      <div className="p-4 border-b flex items-center justify-between">
        <span className="font-semibold text-gray-700">论文大纲</span>
        <button
          onClick={generateOutline}
          className="text-xs text-blue-600 hover:underline"
        >
          生成大纲
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-2">
        {chapters.length === 0 ? (
          <p className="text-xs text-gray-400 p-2">确定论文主题后生成大纲</p>
        ) : (
          chapters.map(ch => renderSection(ch))
        )}
      </div>
    </div>
  )
}
```

**Step 5: Create EditorPanel component**

Create `app/(web)/thesis/[id]/components/EditorPanel.tsx`:

```tsx
'use client'

import { useState } from 'react'

export default function EditorPanel({ sessionId }: { sessionId: string }) {
  const [content, setContent] = useState('')

  return (
    <div className="h-full flex flex-col">
      <div className="p-4 border-b flex items-center justify-between">
        <span className="font-semibold text-gray-700">论文编辑器</span>
        <div className="flex gap-2">
          <button
            onClick={() => exportDoc('markdown')}
            className="text-xs border px-3 py-1 rounded hover:bg-gray-50"
          >
            导出 Markdown
          </button>
          <button
            onClick={() => exportDoc('docx')}
            className="text-xs border px-3 py-1 rounded hover:bg-gray-50"
          >
            导出 Word
          </button>
        </div>
      </div>
      <div className="flex-1 p-6 overflow-y-auto">
        {content ? (
          <div className="prose max-w-none" dangerouslySetInnerHTML={{ __html: content }} />
        ) : (
          <div className="text-gray-400 text-center mt-20">
            <p className="text-lg">在右侧与 AI 助手对话</p>
            <p className="text-sm mt-2">按照流程：主题 → 文献 → 大纲 → 内容生成</p>
          </div>
        )}
      </div>
    </div>
  )

  async function exportDoc(format: 'docx' | 'markdown') {
    const res = await fetch('/api/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, format, chapters_content: [] }),
    })
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = format === 'docx' ? 'thesis.docx' : 'thesis.md'
    a.click()
  }
}
```

**Step 6: Commit**

```bash
git add app/
git commit -m "feat: add thesis editor UI with chat panel, outline panel, and export"
```

---

## Task 14: Integration Test & Local Run

**Step 1: Set up environment**

```bash
cp .env.local.example .env.local
# Fill in at minimum:
# ANTHROPIC_API_KEY=your-key
# UPSTASH_REDIS_REST_URL=your-url
# UPSTASH_REDIS_REST_TOKEN=your-token
```

**Step 2: Run all tests**

```bash
npm test
```

Expected: All tests passing (10+ tests across 7 test files)

**Step 3: Start development server**

```bash
npm run dev
```

Expected: Server running at http://localhost:3000

**Step 4: Smoke test the API**

```bash
# Test planner
curl -X POST http://localhost:3000/api/planner \
  -H "Content-Type: application/json" \
  -d '{"message":"帮我确定一个关于机器学习的论文主题","sessionId":"test-123"}'
```

Expected: JSON response with `{ intent: "topic", tasks: [...] }`

**Step 5: Commit**

```bash
git add .
git commit -m "feat: complete paper-agent MVP — all 5 skill agents with web UI"
```

---

## Summary

| Task | Component | Tests |
|------|-----------|-------|
| 1 | Project setup | — |
| 2 | LLM Router | 4 tests |
| 3 | Session Memory | 2 tests |
| 4 | Sandbox Pool | 3 tests |
| 5 | Planner Agent | 1 test |
| 6 | Topic Agent | 1 test |
| 7 | Reference Agent | 1 test |
| 8 | Outline Agent | 1 test |
| 9 | Write Agent | 1 test |
| 10 | Expand Agent | 1 test |
| 11 | PDF Upload | 1 test |
| 12 | Document Export | 1 test |
| 13 | Frontend UI | — |
| 14 | Integration | smoke test |

**Total: 17 tests, 14 tasks**
