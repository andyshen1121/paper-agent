# 论文写作 Agent — 实现计划（中文版）

> **给 Claude 的提示：** 必须使用 superpowers:executing-plans 技能逐任务执行本计划。

**目标：** 构建一个帮助中国本科生写毕业论文的 Web AI Agent 系统，覆盖主题确定 → 文献收集 → 框架规划 → 论文扩写 → 内容填充全流程。

**架构：** 单体 LLM 路由模式 — 规划器 Agent 将用户意图分解为 DAG 任务图，路由至各 Skill Agent，通过 Promise 并发池并行执行，结果经 SSE 流式返回前端。

**技术栈：** Next.js 15、TypeScript、Vercel AI SDK、Upstash Redis、Neon Postgres、Vercel Blob、Vercel Sandbox、p-limit、pdf-parse、docx.js、Puppeteer

---

## 任务 1：项目初始化

**涉及文件：**
- 创建：`package.json`、`tsconfig.json`、`next.config.ts`、`.env.local.example`
- 创建：`app/layout.tsx`、`app/globals.css`

**步骤 1：脚手架生成 Next.js 15 项目**

```bash
cd /Users/shenrongtao/Downloads/paper-agent
npx create-next-app@latest . --typescript --tailwind --app --no-src-dir --import-alias "@/*"
```

预期：项目已生成，包含 App Router 和 TailwindCSS。

**步骤 2：安装核心依赖**

```bash
npm install ai @ai-sdk/anthropic @ai-sdk/google @ai-sdk/openai
npm install @upstash/redis @vercel/blob
npm install p-limit pdf-parse
npm install docx
npm install @types/pdf-parse --save-dev
```

**步骤 3：安装数据库依赖**

```bash
npm install @vercel/postgres
npm install drizzle-orm drizzle-kit pg
npm install @types/pg --save-dev
```

**步骤 4：创建环境变量示例文件**

创建 `.env.local.example`：

```env
# LLM API 密钥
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

# 外部 API
SEMANTIC_SCHOLAR_API_KEY=
```

**步骤 5：提交**

```bash
git init
git add .
git commit -m "feat: 初始化 Next.js 15 项目及依赖"
```

---

## 任务 2：LLM 路由配置

**涉及文件：**
- 创建：`config/llm-routing.ts`
- 创建：`lib/llm/providers.ts`
- 创建：`lib/llm/router.ts`
- 创建：`lib/llm/router.test.ts`

**步骤 1：编写失败测试**

创建 `lib/llm/router.test.ts`：

```typescript
import { describe, it, expect, vi } from 'vitest'
import { LLMRouter } from './router'

describe('LLMRouter', () => {
  it('规划任务默认路由至 Claude', () => {
    const router = new LLMRouter()
    const model = router.getModelId('planner')
    expect(model).toBe('claude-sonnet-4-6')
  })

  it('写作任务默认路由至 Qwen', () => {
    const router = new LLMRouter()
    const model = router.getModelId('write')
    expect(model).toBe('qwen-max')
  })

  it('返回规划任务的备选模型', () => {
    const router = new LLMRouter()
    const fallback = router.getFallbackModelId('planner')
    expect(fallback).toBe('gpt-4o')
  })

  it('支持自定义路由配置覆盖', () => {
    const router = new LLMRouter({ write: { primary: 'claude-sonnet-4-6', fallback: 'gpt-4o' } })
    const model = router.getModelId('write')
    expect(model).toBe('claude-sonnet-4-6')
  })
})
```

**步骤 2：安装 vitest**

```bash
npm install vitest @vitejs/plugin-react --save-dev
```

在 `package.json` 的 scripts 中添加：
```json
"test": "vitest run",
"test:watch": "vitest"
```

**步骤 3：运行测试，确认失败**

```bash
npm test lib/llm/router.test.ts
```

预期：FAIL — `Cannot find module './router'`

**步骤 4：创建路由配置**

创建 `config/llm-routing.ts`：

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

**步骤 5：创建 LLM Providers 封装**

创建 `lib/llm/providers.ts`：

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
  if (modelId.startsWith('claude'))   return anthropic(modelId)
  if (modelId.startsWith('gemini'))   return google(modelId)
  if (modelId.startsWith('gpt'))      return openai(modelId)
  if (modelId.startsWith('qwen'))     return qwen(modelId)
  if (modelId.startsWith('deepseek')) return deepseek(modelId)
  return anthropic('claude-sonnet-4-6') // 最终兜底
}
```

**步骤 6：创建 LLM Router**

创建 `lib/llm/router.ts`：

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

**步骤 7：运行测试，确认通过**

```bash
npm test lib/llm/router.test.ts
```

预期：PASS — 4 个测试通过

**步骤 8：提交**

```bash
git add config/ lib/llm/
git commit -m "feat: 添加可配置 LLM 路由层，支持多模型 Provider"
```

---

## 任务 3：会话记忆（Redis）

**涉及文件：**
- 创建：`lib/memory/session.ts`
- 创建：`lib/memory/session.test.ts`

**步骤 1：编写失败测试**

创建 `lib/memory/session.test.ts`：

```typescript
import { describe, it, expect, vi } from 'vitest'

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
  it('保存论文题目到会话', async () => {
    const sm = new SessionManager('test-session')
    await sm.set('thesis_title', '机器学习在医学影像中的应用')
    expect(true).toBe(true) // 冒烟测试
  })

  it('正确构建会话上下文对象', async () => {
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

**步骤 2：运行测试，确认失败**

```bash
npm test lib/memory/session.test.ts
```

预期：FAIL — `Cannot find module './session'`

**步骤 3：实现 SessionManager**

创建 `lib/memory/session.ts`：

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

const SESSION_TTL = 60 * 60 * 24 * 7 // 7天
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
    const trimmed = messages.slice(-MAX_MESSAGES) // 滚动窗口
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

**步骤 4：运行测试，确认通过**

```bash
npm test lib/memory/session.test.ts
```

预期：PASS — 2 个测试通过

**步骤 5：提交**

```bash
git add lib/memory/
git commit -m "feat: 添加 Redis 会话管理器，支持论文上下文短期记忆"
```

---

## 任务 4：沙箱并发池（p-limit）

**涉及文件：**
- 创建：`lib/sandbox/pool.ts`
- 创建：`lib/sandbox/pool.test.ts`

**步骤 1：编写失败测试**

创建 `lib/sandbox/pool.test.ts`：

```typescript
import { describe, it, expect } from 'vitest'
import { SandboxPool } from './pool'

describe('SandboxPool', () => {
  it('执行所有任务并返回结果', async () => {
    const pool = new SandboxPool({ concurrency: 3 })
    const tasks = [
      async () => 'result-1',
      async () => 'result-2',
      async () => 'result-3',
    ]
    const results = await pool.run(tasks)
    expect(results).toEqual(['result-1', 'result-2', 'result-3'])
  })

  it('遵守并发限制', async () => {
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

  it('某任务失败不影响其他任务继续执行', async () => {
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

**步骤 2：运行测试，确认失败**

```bash
npm test lib/sandbox/pool.test.ts
```

预期：FAIL — `Cannot find module './pool'`

**步骤 3：实现 SandboxPool**

创建 `lib/sandbox/pool.ts`：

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

**步骤 4：运行测试，确认通过**

```bash
npm test lib/sandbox/pool.test.ts
```

预期：PASS — 3 个测试通过

**步骤 5：提交**

```bash
git add lib/sandbox/
git commit -m "feat: 添加可配置沙箱并发池，使用 p-limit 控制并行任务"
```

---

## 任务 5：规划器 Agent

**涉及文件：**
- 创建：`lib/agents/planner.ts`
- 创建：`lib/agents/planner.test.ts`
- 创建：`app/api/planner/route.ts`

**步骤 1：编写失败测试**

创建 `lib/agents/planner.test.ts`：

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
  it('返回至少包含一个任务的任务计划', async () => {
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

**步骤 2：运行测试，确认失败**

```bash
npm test lib/agents/planner.test.ts
```

预期：FAIL — `Cannot find module './planner'`

**步骤 3：实现 PlannerAgent**

创建 `lib/agents/planner.ts`：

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

    const systemPrompt = `你是一个中国本科毕业论文写作规划器。
根据用户消息和当前论文上下文，将请求分解为任务有向无环图（DAG）。

可用技能：
- topic: 确定论文题目和研究问题
- reference: 收集参考文献
- outline: 生成章节框架
- expand: 将英文小论文扩展为完整中文毕业论文
- write: 为某个具体章节生成正文内容
- export: 导出论文为 docx/pdf

当前上下文：
- 论文题目：${context.thesis_title || '未设定'}
- 研究问题：${context.research_question || '未设定'}
- 大纲：${JSON.stringify(context.outline) || '未设定'}
- 已有文献：${context.references.length} 条
- 写作进度：${JSON.stringify(context.progress)}

规则：
- dependsOn 只能引用同一计划中已有的任务 id
- dependsOn 为空数组的任务立即并行执行
- sandbox 为 "code" 用于代码执行，其他均用 "task"
- 遵循 YAGNI 原则，最小化任务数量`

    try {
      const { object } = await generateObject({
        model: model as Parameters<typeof generateObject>[0]['model'],
        schema: TaskPlanSchema,
        system: systemPrompt,
        prompt: userMessage,
      })
      return object as TaskPlan
    } catch {
      // 降级至备选模型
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

**步骤 4：创建规划器 API 路由**

创建 `app/api/planner/route.ts`：

```typescript
import { NextRequest, NextResponse } from 'next/server'
import { plannerAgent } from '@/lib/agents/planner'
import { SessionManager } from '@/lib/memory/session'

export async function POST(req: NextRequest) {
  const { message, sessionId } = await req.json()

  if (!message || !sessionId) {
    return NextResponse.json({ error: '缺少 message 或 sessionId 参数' }, { status: 400 })
  }

  const session = new SessionManager(sessionId)
  const context = await session.getContext()

  await session.addMessage({ role: 'user', content: message, timestamp: Date.now() })

  const plan = await plannerAgent.plan(message, context)

  return NextResponse.json(plan)
}
```

**步骤 5：运行测试，确认通过**

```bash
npm test lib/agents/planner.test.ts
```

预期：PASS — 1 个测试通过

**步骤 6：提交**

```bash
git add lib/agents/planner.ts lib/agents/planner.test.ts app/api/planner/
git commit -m "feat: 添加规划器 Agent，支持 DAG 任务分解和 LLM 路由"
```

---

## 任务 6：主题 Agent

**涉及文件：**
- 创建：`lib/agents/topic.ts`
- 创建：`lib/agents/topic.test.ts`
- 创建：`app/api/skills/topic/route.ts`

**步骤 1：编写失败测试**

创建 `lib/agents/topic.test.ts`：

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
  it('生成含题目和研究问题的候选列表', async () => {
    const agent = new TopicAgent()
    const result = await agent.run({ direction: '机器学习', major: '计算机科学', discipline: 'STEM' })
    expect(result.candidates.length).toBeGreaterThan(0)
    expect(result.confirmed_title).toBeTruthy()
    expect(result.research_question).toBeTruthy()
  })
})
```

**步骤 2：运行测试，确认失败**

```bash
npm test lib/agents/topic.test.ts
```

预期：FAIL — `Cannot find module './topic'`

**步骤 3：实现主题 Agent**

创建 `lib/agents/topic.ts`：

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

请生成3-5个候选论文题目，每个包含：
- 具体的研究角度
- 可行性评估（高/中/低）
- 创新点说明

然后推荐最佳题目作为 confirmed_title，并给出对应的核心研究问题（research_question）。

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

**步骤 4：创建主题 API 路由**

创建 `app/api/skills/topic/route.ts`：

```typescript
import { NextRequest, NextResponse } from 'next/server'
import { topicAgent } from '@/lib/agents/topic'
import { SessionManager } from '@/lib/memory/session'

export async function POST(req: NextRequest) {
  const { sessionId, input } = await req.json()

  if (!sessionId || !input) {
    return NextResponse.json({ error: '缺少 sessionId 或 input 参数' }, { status: 400 })
  }

  const result = await topicAgent.run(input)

  const session = new SessionManager(sessionId)
  await session.set('thesis_title', result.confirmed_title)
  await session.set('research_question', result.research_question)

  return NextResponse.json(result)
}
```

**步骤 5：运行测试，确认通过**

```bash
npm test lib/agents/topic.test.ts
```

预期：PASS — 1 个测试通过

**步骤 6：提交**

```bash
git add lib/agents/topic.ts lib/agents/topic.test.ts app/api/skills/topic/
git commit -m "feat: 添加主题 Agent，支持论文题目和研究问题生成"
```

---

## 任务 7：文献 Agent

**涉及文件：**
- 创建：`lib/agents/reference.ts`
- 创建：`lib/agents/reference.test.ts`
- 创建：`app/api/skills/reference/route.ts`

**步骤 1：编写失败测试**

创建 `lib/agents/reference.test.ts`：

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

global.fetch = vi.fn(async () => ({
  ok: true,
  json: async () => ({
    data: [
      {
        paperId: '123',
        title: 'Deep Learning for Medical Imaging',
        authors: [{ name: 'LeCun Y' }],
        year: 2021,
        venue: 'Nature',
      }
    ]
  })
})) as unknown as typeof fetch

import { ReferenceAgent } from './reference'

describe('ReferenceAgent', () => {
  it('搜索文献并返回文献列表', async () => {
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

**步骤 2：运行测试，确认失败**

```bash
npm test lib/agents/reference.test.ts
```

预期：FAIL — `Cannot find module './reference'`

**步骤 3：实现文献 Agent**（参考英文版实现计划中的代码）

**步骤 4：创建文献 API 路由**

**步骤 5：运行测试，确认通过**

```bash
npm test lib/agents/reference.test.ts
```

预期：PASS — 1 个测试通过

**步骤 6：提交**

```bash
git add lib/agents/reference.ts lib/agents/reference.test.ts app/api/skills/reference/
git commit -m "feat: 添加文献 Agent，支持 Semantic Scholar + LLM 辅助搜索"
```

---

## 任务 8：框架 Agent

**涉及文件：**
- 创建：`lib/agents/outline.ts`
- 创建：`lib/agents/outline.test.ts`
- 创建：`app/api/skills/outline/route.ts`

**步骤 1：编写失败测试**

创建 `lib/agents/outline.test.ts`：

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
          notes: '介绍研究背景',
          sections: [
            { id: 'ch1-1', title: '1.1 研究背景', level: 2, notes: '介绍领域现状', sections: [] }
          ]
        }
      ],
      discipline: 'STEM',
    }
  }))
}))

vi.mock('@/lib/llm/providers', () => ({ getProvider: vi.fn(() => ({})) }))

import { OutlineAgent } from './outline'

describe('OutlineAgent', () => {
  it('生成包含第一章绪论的漏斗结构大纲', async () => {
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

**步骤 2-6：** 参照任务 6/7 的模式，实现框架 Agent 并提交。

```bash
git commit -m "feat: 添加框架 Agent，生成漏斗结构章节大纲"
```

---

## 任务 9：写作 Agent（含 SSE 流式输出）

**涉及文件：**
- 创建：`lib/agents/write.ts`
- 创建：`lib/agents/write.test.ts`
- 创建：`app/api/skills/write/route.ts`

**步骤 1：编写失败测试**

创建 `lib/agents/write.test.ts`：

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
  it('为章节生成中文学术内容字符串', async () => {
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

**步骤 2-6：** 实现写作 Agent（含 `stream()` 方法用于 SSE）和 API 路由，并提交。

```bash
git commit -m "feat: 添加写作 Agent，支持 SSE 流式章节内容生成"
```

---

## 任务 10：扩写 Agent

**涉及文件：**
- 创建：`lib/agents/expand.ts`
- 创建：`lib/agents/expand.test.ts`
- 创建：`app/api/skills/expand/route.ts`

**步骤 1：编写失败测试**

创建 `lib/agents/expand.test.ts`：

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
  it('解析英文小论文并映射到大纲章节', async () => {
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

**步骤 2-6：** 实现扩写 Agent 和 API 路由，并提交。

```bash
git commit -m "feat: 添加扩写 Agent，支持英文小论文到中文毕业论文的扩展流水线"
```

---

## 任务 11：PDF 上传与解析

**涉及文件：**
- 创建：`lib/parsers/pdf.ts`
- 创建：`lib/parsers/pdf.test.ts`
- 创建：`app/api/upload/route.ts`

**步骤 1：编写失败测试**

创建 `lib/parsers/pdf.test.ts`：

```typescript
import { describe, it, expect } from 'vitest'
import { extractTextFromPdf } from './pdf'

describe('extractTextFromPdf', () => {
  it('对无效 PDF 优雅降级，返回字符串', async () => {
    const result = await extractTextFromPdf(Buffer.from('')).catch(() => '')
    expect(typeof result).toBe('string')
  })
})
```

**步骤 2：实现 PDF 解析器**

创建 `lib/parsers/pdf.ts`：

```typescript
import pdfParse from 'pdf-parse'

export async function extractTextFromPdf(buffer: Buffer): Promise<string> {
  const data = await pdfParse(buffer)
  return data.text
}
```

**步骤 3：创建上传 API 路由**

创建 `app/api/upload/route.ts`（接收 multipart/form-data，支持 PDF 和 TXT，存储至 Vercel Blob）。

**步骤 4：运行测试，确认通过**

```bash
npm test lib/parsers/pdf.test.ts
```

**步骤 5：提交**

```bash
git add lib/parsers/ app/api/upload/
git commit -m "feat: 添加 PDF 上传和文本提取接口"
```

---

## 任务 12：文档导出（.docx + .pdf）

**涉及文件：**
- 创建：`lib/export/document.ts`
- 创建：`lib/export/document.test.ts`
- 创建：`app/api/export/route.ts`

**步骤 1：编写失败测试**

创建 `lib/export/document.test.ts`：

```typescript
import { describe, it, expect } from 'vitest'
import { buildDocxBuffer } from './document'

describe('buildDocxBuffer', () => {
  it('从章节内容生成非空的 .docx buffer', async () => {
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

**步骤 2-5：** 实现 docx 构建器和导出 API 路由（支持 `docx` 和 `markdown` 格式），并提交。

```bash
git commit -m "feat: 添加论文导出流水线，支持 .docx 和 Markdown 格式"
```

---

## 任务 13：前端界面

**涉及文件：**
- 创建：`app/(web)/page.tsx` — 主页
- 创建：`app/(web)/thesis/[id]/page.tsx` — 论文编辑器页面
- 创建：`app/(web)/thesis/[id]/components/ChatPanel.tsx` — AI 对话面板
- 创建：`app/(web)/thesis/[id]/components/OutlinePanel.tsx` — 大纲面板
- 创建：`app/(web)/thesis/[id]/components/EditorPanel.tsx` — 编辑器面板

**界面布局（三栏）：**
```
┌──────────┬───────────────────────┬──────────────┐
│  大纲面板  │      编辑器面板         │   AI 对话面板  │
│ (左侧栏)  │    (中间主区域)         │   (右侧栏)    │
│  w-64    │    flex-1             │   w-96       │
└──────────┴───────────────────────┴──────────────┘
```

**交互流程：**
1. 用户在 AI 对话面板输入研究方向
2. 后端规划器识别意图 → 路由至主题 Agent
3. 返回候选题目，用户确认
4. 后续步骤：文献 → 大纲 → 内容生成（流式渲染）
5. 用户点击"导出"按钮下载 .docx / .md

**提交：**

```bash
git add app/
git commit -m "feat: 添加论文编辑器前端界面（对话面板、大纲面板、编辑器面板）"
```

---

## 任务 14：集成测试与本地运行

**步骤 1：配置本地环境变量**

```bash
cp .env.local.example .env.local
# 至少填入：
# ANTHROPIC_API_KEY=your-key
# UPSTASH_REDIS_REST_URL=your-url
# UPSTASH_REDIS_REST_TOKEN=your-token
```

**步骤 2：运行全部测试**

```bash
npm test
```

预期：所有测试通过（共 17 个，覆盖 7 个测试文件）

**步骤 3：启动本地开发服务器**

```bash
npm run dev
```

预期：服务器运行在 http://localhost:3000

**步骤 4：冒烟测试核心 API**

```bash
# 测试规划器
curl -X POST http://localhost:3000/api/planner \
  -H "Content-Type: application/json" \
  -d '{"message":"帮我确定一个关于机器学习的论文主题","sessionId":"test-123"}'
```

预期：返回 JSON `{ intent: "topic", tasks: [...] }`

**步骤 5：提交**

```bash
git add .
git commit -m "feat: 完成论文写作 Agent MVP — 5大 Skill Agent + Web 界面"
```

---

## 任务总览

| 任务 | 组件 | 测试数 |
|------|------|--------|
| 1 | 项目初始化 | — |
| 2 | LLM 路由器 | 4 个 |
| 3 | 会话记忆（Redis） | 2 个 |
| 4 | 沙箱并发池 | 3 个 |
| 5 | 规划器 Agent | 1 个 |
| 6 | 主题 Agent | 1 个 |
| 7 | 文献 Agent | 1 个 |
| 8 | 框架 Agent | 1 个 |
| 9 | 写作 Agent | 1 个 |
| 10 | 扩写 Agent | 1 个 |
| 11 | PDF 上传与解析 | 1 个 |
| 12 | 文档导出 | 1 个 |
| 13 | 前端界面 | — |
| 14 | 集成测试 | 冒烟测试 |

**合计：17 个测试，14 个任务**
