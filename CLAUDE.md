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
  → SessionManager 从 Redis 加载 ThesisContext
  → PlannerAgent.plan() 用 generateObject 输出 TaskPlan（DAG）
  → 按依赖顺序调度，sandboxPool.run() 并行执行各任务
  → POST /api/skills/{skill} 分发给对应 Skill Agent
  → SSE 流式推送到前端（write skill 用 `toUIMessageStreamResponse()`）
  → POST /api/export 生成 .docx 或 Markdown
```

### LLM 路由

`config/llm-routing.ts` 是唯一的模型配置入口，定义每种任务的首选/备选模型。修改模型路由只需改此文件，不涉及业务逻辑。

`lib/llm/router.ts` 导出单例 `llmRouter`，所有 Agent 通过 `llmRouter.getModelId(task)` 和 `llmRouter.getFallbackModelId(task)` 获取模型 ID，再由 `lib/llm/providers.ts` 的 `getProvider(modelId)` 返回 Vercel AI SDK 的 provider 实例。失败时 Agent 自行 catch 并切换到 fallback 模型。

### 会话记忆

`lib/memory/session.ts` 的 `SessionManager` 以 `session:{sessionId}` 为 key 存储 Redis Hash，字段包括 `thesis_title`、`research_question`、`outline_json`（JSON 字符串）、`references`（JSON 字符串）、`progress`、`messages`（滚动窗口，最多 20 条）。TTL 7 天。`getContext()` 返回已解析的 `ThesisContext` 对象。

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
- `write` 流式内容在前端通过 `parseJsonEventStream + uiMessageChunkSchema` 解析 `text-delta`
- 新增按钮/卡片优先保持圆角、轻边框、`shadow-sm` 和浅色交互动效

## 关键约束

- **不使用 LangChain / LangGraph**，路由逻辑全部在 `config/llm-routing.ts` + `lib/llm/router.ts` 中自实现
- **Next.js 16**：动态路由 `params` 类型为 `Promise<{id: string}>`，必须 `await`
- **Qwen / DeepSeek** 通过 OpenAI 兼容端点接入，见 `lib/llm/providers.ts`
- 测试文件与源文件同目录（`*.test.ts`），使用 vitest，路径别名 `@` 指向仓库根目录
- `write` skill 的 `/api/skills/write/route.ts` 返回 `result.toUIMessageStreamResponse()`，是唯一 SSE 流式路由
