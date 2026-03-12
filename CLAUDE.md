# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 常用命令

```bash
npm run dev          # 启动开发服务器（localhost:3000）
npm run build        # 构建生产版本
npm run lint         # ESLint 检查
npm test             # 运行所有测试（vitest run）
npm run test:watch   # 监听模式运行测试

# 运行单个测试文件
npx vitest run lib/agents/planner.test.ts

# 运行单个测试用例
npx vitest run lib/agents/planner.test.ts -t "test name"
```

## 架构概览

### 请求流

```
用户输入 → POST /api/planner
  → 前端 buildClientContext() 将论文状态（题目/大纲/文献/进度）放入 request body
  → PlannerAgent.plan() 用原生 fetch + JSON 输出 TaskPlan（DAG）
  → 按依赖顺序调度各任务
  → POST /api/skills/{skill} 分发给对应 Skill Agent
  → lib/streaming/sse.ts createSSEStream() 统一处理流式输出
  → POST /api/export 生成 .docx 或 Markdown（无需 Redis）
```

### LLM 路由

`config/llm-routing.ts` 是唯一的模型配置入口，定义每种任务的首选/备选模型。修改模型路由只需改此文件，不涉及业务逻辑。

`lib/llm/router.ts` 导出单例 `llmRouter`，所有 Agent 通过 `llmRouter.getModelId(task)` 和 `llmRouter.getFallbackModelId(task)` 获取模型 ID，再由 `lib/llm/providers.ts` 的 `getProvider(modelId)` 返回 Vercel AI SDK 的 provider 实例。失败时 Agent 自行 catch 并切换到 fallback 模型。

### 会话记忆（前端驱动 + Redis 消息）

论文结构化状态（题目、研究问题、大纲、文献、进度）**完全由前端管理**，通过 `WorkspaceShell` 的 React state 维护，每次 API 调用时在 request body 中传递。

Redis 仅存储对话消息（`session:{sessionId}:messages`，List 类型，滚动窗口最多 20 条，TTL 1 天）。`SessionManager` 只有三个方法：`addMessage()`、`getMessages()`、`destroy()`。

`ThesisContext` 接口仍保留供 agent 消费，但由 API 路由从 request body 组装，不再从 Redis 构建。

### 并发沙箱

`lib/sandbox/pool.ts` 导出单例 `sandboxPool`，用 `p-limit`（默认并发 5）包装任务执行。`run()` 全部成功则返回，`runSettled()` 收集各任务结果不中断。

### Skill Agents

每个 Agent 在 `lib/agents/` 中，均为可独立调用的类或函数：

| Agent | 主要方法 | 说明 |
|-------|---------|------|
| `planner.ts` | `plannerAgent.plan(msg, ctx)` | 意图识别，输出 DAG TaskPlan |
| `topic.ts` | `TopicAgent.run()` | 生成候选题目 + research question |
| `reference.ts` | `ReferenceAgent.run()` | Semantic Scholar + LLM 推荐并行 |
| `outline.ts` | `OutlineAgent.run()` | 漏斗结构章节树（递归 z.lazy() schema） |
| `write.ts` | `WriteAgent.run()` / `.stream()` | 批量生成或 SSE 流式输出 |
| `expand.ts` | `ExpandAgent.analyze()` | 解析英文小论文，映射到大纲章节 |
| `chat.ts` | `buildChatPrompt()` | 兜底对话，未命中技能时自由交流（服务对象：本科生/硕士生/博士生/各类论文写作者） |

### 前端结构

`app/(web)/thesis/[id]/page.tsx` 是**异步**服务端组件，必须 `await params`（Next.js 15+ 的 breaking change）。

前端采用 `WorkspaceShell` 统一编排三栏状态：

- `WorkspaceShell.tsx`：会话级状态（题目/大纲/章节内容/进度/消息/执行链）
- `OutlinePanel.tsx`：左栏大纲树 + `@dnd-kit` 拖拽排序 + 章节状态点
- `EditorPanel.tsx`：中栏沉浸式编辑器 + 空状态入口 + 导出工具栏
- `ChatPanel.tsx`：右栏 Agent 对话 + 执行链状态 + 附件上传
- `types.ts`：前端共享类型定义

## UI/UX 开发约定

- 保持三栏沉浸式布局：左 `260px` / 中自适应 / 右 `350px`
- 使用 `bg-slate-50` 与 `bg-white` 层次区分面板，不使用粗重分割线
- 大纲拖拽只改前端排序，不直接修改后端 outline schema
- 所有 skill 路由统一通过 `lib/streaming/sse.ts` 的 `createSSEStream()` 输出 SSE 流，前端通过 `parseSSEResponse()` 解析 `thinking`/`text`/`done`/`error` 事件
- 新增按钮/卡片优先保持圆角、轻边框、`shadow-sm` 和浅色交互动效

### 三栏工具栏对齐规范（必须遵守）

三个面板（OutlinePanel / EditorPanel / ChatPanel）的顶部工具栏**必须**保持视觉一致：

1. **固定高度 + 防压缩**：统一使用 `h-12 shrink-0`。`h-12` 锁死 48px，`shrink-0` 防止 flex column 容器压缩工具栏
2. **边框颜色统一**：三个面板底部边框全部使用 `border-b border-slate-200/80`，不要用 `border-slate-100`（太浅看不见，会造成高度不一致的视觉错觉）
3. **不使用 `py-*` 撑高度**：工具栏高度靠 `h-12` 控制，不要用 `py-3`/`py-4` 撑开（不同内容高度不同会导致面板间不齐）

### 工具栏居中元素的正确方式

**绝对定位是唯一可靠的居中方案**（当左右内容宽度不等时）：

```
禁止: flex-1 两侧夹击 — 左右内容宽度不等时中间元素会偏移
禁止: grid-cols-3 三等分 — 中间列和右侧列内容多时会重叠
正确: absolute + pointer-events 层叠方案
```

正确写法：
```tsx
<div className="relative flex h-12 shrink-0 items-center ...">
  {/* 左侧内容：正常文档流，不设 z-index */}
  <div className="max-w-[200px]">...</div>

  {/* 居中元素：绝对定位 + pointer-events 穿透 */}
  <div className="absolute inset-x-0 top-0 flex h-full items-center justify-center pointer-events-none" style={{ zIndex: 1 }}>
    <div className="pointer-events-auto">
      {/* Tabs 等居中内容 */}
    </div>
  </div>

  {/* 弹性间隔推右侧按钮到最右 */}
  <div className="flex-1" />

  {/* 右侧按钮：正常文档流，不设 z-index */}
  <div className="flex shrink-0 items-center">...</div>
</div>
```

关键点：
- 居中层 `style={{ zIndex: 1 }}` 高于左右（默认 0），确保可点击
- 左侧元素**不要用 `flex-1`**（会铺满整行遮住居中元素），用 `max-w-*` 限宽
- 左右元素**不要设 `z-10` 等高 z-index**，否则会遮住绝对居中的 Tabs
- 外层 `pointer-events-none` + 内层 `pointer-events-auto` 确保只有居中内容本身接收点击

### Tab 切换时右侧按钮显隐

当某些按钮仅在特定 tab 显示时（如导出按钮只在"论文正文"tab 显示）：
- **不要让右侧区域完全消失**：至少保留一个始终可见的按钮（如"重新开始"），防止工具栏高度塌缩
- 使用条件渲染 `{activeView === 'editor' && (<>...</>)}`，将 tab 特定按钮包在 Fragment 中

### 工具栏按钮空间不足时的处理

当工具栏按钮与其他元素（如 Tabs）发生重叠或换行时：
- **优先改为图标按钮**：去掉文字标签，仅保留图标 + hover tooltip
- Tooltip 使用 `group/group-hover` 实现：`<span className="pointer-events-none absolute -bottom-8 ... opacity-0 group-hover:opacity-100">`
- 图标按钮尺寸统一 `h-8 w-8`，使用 `rounded-md` 圆角
- **不要用 `whitespace-nowrap` 硬撑文字按钮**——如果需要 nowrap 才不换行，说明空间已不足，应改为图标按钮

## 关键约束

- **不使用 LangChain / LangGraph**，路由逻辑全部在 `config/llm-routing.ts` + `lib/llm/router.ts` 中自实现
- **Next.js 16**：动态路由 `params` 类型为 `Promise<{id: string}>`，必须 `await`
- **Qwen / DeepSeek** 通过 OpenAI 兼容端点接入，见 `lib/llm/providers.ts`
- 测试文件与源文件同目录（`*.test.ts`），使用 vitest，路径别名 `@` 指向仓库根目录
- 所有 skill 路由通过 `createSSEStream()` 返回统一 SSE 格式，不再使用 Vercel AI SDK 的 `toUIMessageStreamResponse()`
- `ALIYUN_CODING_API_KEY` 是必需的环境变量，所有 LLM 调用（qwen3/glm/kimi/MiniMax）都经阿里云 Coding Plan 端点

## 调试教训（必须遵守，不要再犯）

### 1. Upstash Redis placeholder URL = 隐性超时炸弹
- `@upstash/redis` 默认 5 次重试 + 指数退避；placeholder URL 导致 DNS 超时 6s × 重试 = 30s+
- **必须**用 `isRedisConfigured()` 检测 URL 是否包含 `placeholder`，不可用时设为 `null`，所有方法开头守卫跳过
- 同时设置 `retry: { retries: 0 }` 避免重试放大延迟

### 2. DashScope Coding Plan API — `enable_thinking` 默认 false
- 阿里云 Coding Plan 端点 (`coding.dashscope.aliyuncs.com`) 的 `enable_thinking` **默认关闭**
- 需要思考过程必须显式传 `enable_thinking: true`；不需要思考的（如 planner）传 `false`
- 思考内容在 SSE 流的 `delta.reasoning_content` 字段，非 `delta.content`
- **不要用 `providerOptions.openai`** 注入自定义参数，不可靠；用 custom fetch wrapper
- **`enable_thinking` 和 `response_format: {type: "json_object"}` 互斥**，不能同时使用。需要 JSON 输出时，用 prompt 引导模型输出 JSON，再手动解析

### 3. Vercel AI SDK `uiMessageChunkSchema` 严格校验
- 自定义 SSE 事件不符合 `uiMessageChunkSchema`，会被静默丢弃（`part.success === false`）
- 自定义格式必须用 `reader.read()` + 手动 JSON.parse 解析，不能用 `consumeStream + parseJsonEventStream`
- 手动解析时 `try/finally { reader.releaseLock() }` 确保退出，否则 loading 状态永远不停

### 4. 模型路由配置
- 可用模型列表以 `config/llm-routing.ts` 注释为准，不要猜测模型名
- 修改路由前先确认模型在对应端点可用
- Planner 不需要深度思考，用 `enableThinking: false` + fast path 正则优先匹配常见意图

### 5. `@ai-sdk/openai` v3 默认走 `/responses` 端点
- v3 的 `createOpenAI()(modelId)` 默认用 `createResponsesModel` → 请求 `/responses`
- DashScope/DeepSeek 等 OpenAI 兼容端点**不支持** Responses API，返回 404 `Not Found`
- **必须**用 `.chat(modelId)` 强制走 `/chat/completions`
- 对需要结构化输出（generateObject）且 SDK 兼容性差的端点，优先用原生 fetch + `response_format: {type:"json_object"}` + zod 手动校验，比依赖 SDK 的 generateObject 更可靠

### 6. 流式内容容器必须自动滚动
- `overflow-y-auto` + `max-h-*` 的容器在内容流式追加时**不会**自动滚到底部
- 必须用 `useEffect` 监听内容变化，设置 `containerRef.current.scrollTop = containerRef.current.scrollHeight`
- 不要用 `scrollIntoView`（在 overflow 容器内部的锚点元素上不可靠），直接操作 `scrollTop`

### 7. Planner 路由必须由 LLM 驱动，不要用正则
- fast path 正则**仅限**元问题（"你是谁"）和导出（"导出docx"），其他**全部**交给 LLM 判断
- 正则路由无法理解上下文语义，会导致"生成绪论的研究背景"被误匹配到 topic
- LLM 路由的前提是 **context 必须完整**（thesis_title、outline 等），否则 LLM 也无法正确判断
- 如果 Redis 不可用，需要有替代方案（如前端传 context、内存缓存）保证 planner 能感知会话状态
- **Planner system prompt 必须包含完整大纲**（含小节 id + 标题），否则 LLM 无法为 write 任务填充正确的 `section_id`
- **write 任务的 input 格式必须在 prompt 中明确说明**：指定小节 → `{"section_id":"ch1-1"}`，指定整章 → 每个小节各一个 task，生成全文 → 空 input

### 8. DashScope 流式 `delta.content` 可能是累计全文而非增量
- 某些模型（如 qwen3.5-plus 开启 `enable_thinking`）的 `delta.content` 返回的是**从头到当前的累计全文**，而非标准的增量 delta
- 直接 `fullText += delta.content` 会导致内容指数级重复（每段比上段多一倍）
- **必须**检测累计模式：如果新 content 以之前累计值开头，只取 `content.slice(prevContent.length)` 作为真正增量
- `delta.reasoning_content` 同理，也需要做相同的去重处理

### 9. `enable_thinking: true` 时超时必须加倍
- 开启思考后，模型先输出 thinking 再输出 content，总耗时远超普通模式
- 默认 60s 超时会导致流中断（数据已部分输出但被 `AbortSignal.timeout` 中止）
- **所有开启 thinking 的路由，超时至少设 120s**
- 流中断后不应尝试备用模型（会导致重复输出），一旦有数据已发出就视为成功

### 10. 流式内容区域禁止用动态 key 或 AnimatePresence
- 流式输出时内容高频更新，如果 React 列表项的 `key` 包含变化值（如 `${id}-${token}`），每次更新都会卸载重建 DOM，导致**整个区域闪烁**
- framer-motion 的 `AnimatePresence` + `motion.article` 在高频更新场景下会反复触发入场动画（opacity 0→1），加剧闪烁
- **流式内容列表必须用稳定 key**（如 `chapter.id`），用普通 `<article>` 而非 `motion.article`
- 高亮效果应通过 CSS transition（如 `transition-colors`）实现，不要通过改变 key 触发重渲染
