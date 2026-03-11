# 论文写作 Agent — 系统设计文档

**日期：** 2026-03-08
**状态：** 已批准

---

## 概述

一个面向中国本科毕业生的 AI 论文写作辅助系统，覆盖论文写作全流程：确定主题 → 收集文献 → 规划框架 → 小论文扩写 → 内容填充。

**目标用户：** 中国本科毕业生（跨学科通用）
**交互界面：** Web 应用（Next.js）
**开发语言：** TypeScript

---

## 核心功能（按优先级）

1. **主题 Agent** — 帮助用户确定论文题目和研究问题
2. **文献 Agent** — 通过网络搜索 + PDF 上传 + LLM 辅助收集参考文献
3. **框架 Agent** — 生成漏斗结构的章节框架
4. **扩写 Agent** — 将用户自写的英文小论文扩展为完整的中文毕业论文
5. **写作 Agent** — 按照各章节填充中文学术内容
6. **对话 Agent** — 兜底对话，未命中技能时与用户自由交流

---

## 系统架构

### 整体架构图

```
┌─────────────────────────────────────────────────────────┐
│                     Web 前端（Next.js）                   │
│         流式 UI · SSE 实时推送 · 论文编辑器               │
└────────────────────┬────────────────────────────────────┘
                     │ HTTP / SSE
┌────────────────────▼────────────────────────────────────┐
│              API 层（Next.js Route Handlers）             │
│         路由鉴权 · 会话管理 · 文件上传 · 流式输出          │
└────────────────────┬────────────────────────────────────┘
                     │
┌────────────────────▼────────────────────────────────────┐
│              规划器 Agent（LLM 路由器）                   │
│   意图识别 → 任务分解（DAG）→ Skill 路由 → 并行调度 → 聚合 │
└──┬─────────┬──────────┬─────────┬──────────┬────────────┘
   │         │          │         │          │
┌──▼──┐ ┌───▼──┐ ┌──────▼─┐ ┌───▼──┐ ┌────▼────┐ ┌───▼──┐
│主题  │ │文献   │ │框架     │ │扩写   │ │写作     │ │对话   │
│Agent│ │Agent │ │Agent   │ │Agent │ │Agent   │ │Agent │
└──┬──┘ └───┬──┘ └──────┬─┘ └───┬──┘ └────┬────┘ └───┬──┘
   │         │          │         │          │          │
┌──▼─────────▼──────────▼─────────▼──────────▼────────────┐
│                      沙箱池                              │
│   代码执行：Vercel Sandbox  ·  任务并行：p-limit 并发池    │
└────────────────────┬────────────────────────────────────┘
                     │
┌────────────────────▼────────────────────────────────────┐
│              基础设施层（Vercel 全家桶）                   │
│  Upstash Redis（会话）· Neon Postgres（数据）· Blob（文件）│
│  AI SDK：Claude / Gemini / Qwen（配置化路由）             │
└─────────────────────────────────────────────────────────┘
```

---

## 规划器 Agent 与 LLM 路由

### 任务计划格式（有向无环图 DAG）

```typescript
interface TaskPlan {
  intent: "topic" | "reference" | "outline" | "expand" | "write" | "export";
  tasks: Task[];
}

interface Task {
  id: string;
  skill: SkillAgent;             // 目标 Skill Agent 名称
  input: Record<string, unknown>; // 输入参数
  dependsOn: string[];            // 空数组 = 无依赖，立即并行执行
  sandbox: "code" | "task";      // code=Vercel沙箱，task=Promise并发池
}
```

### 典型执行流

```
规划器分解 →
  [任务1: 主题]                            无依赖，立即执行
  [任务2: 文献]  依赖: 任务1
  [任务3: 框架]  依赖: 任务1               与任务2并行执行
  [任务4: 扩写]  依赖: 任务2, 任务3
  [任务5~N: 写作] 依赖: 任务4             各章节并行执行
```

### LLM 路由表（完全可配置）

| 任务类型 | 首选模型 | 备选模型 | 选择原因 |
|---------|---------|---------|---------|
| 规划/推理（Planner） | Claude Sonnet | GPT-4o | 长上下文推理能力强 |
| 中文写作（Write） | Qwen-Max | DeepSeek-V3 | 中文学术写作质量高 |
| 文献搜索辅助 | Gemini Pro | Claude | 实时搜索/Grounding 能力 |
| 框架生成（Outline） | Claude / Qwen | — | 结构化输出稳定 |
| 小论文解析（Expand） | Claude | GPT-4o | 长文档理解能力 |
| 兜底对话（Chat） | Kimi-K2.5 | Qwen3.5-Plus | 对话体验流畅，知识面广 |

- 所有首选/备选模型均通过 `config/llm-routing.ts` 配置，无需修改代码即可切换
- 降级链：首选模型 → 备选模型 → Claude Sonnet（最终兜底）
- 通过 Vercel AI SDK 统一封装，支持 streaming

---

## 六大 Skill Agent 设计

### 1. 主题 Agent（Topic Agent）
- **输入：** 用户的研究方向 / 专业 / 兴趣描述
- **输出：** 3-5 个候选题目 + 确定的论文题目 + 研究问题（Research Question）
- **流程：** LLM 生成候选 → 用户选择 → 追问细化

### 2. 文献 Agent（Reference Agent）
- **输入：** 论文题目 + 研究问题
- **并行执行：**
  - ① Semantic Scholar API + CrossRef API（免费稳定的英文文献）
  - ② LLM（Gemini/Qwen）推荐中文文献搜索方向（用户自行去知网下载）
  - ③ 用户上传 PDF → pdf-parse 提取元数据
- **输出：** 结构化文献列表，支持 GB/T 7714 格式和 BibTeX 格式
- **备注：** 知网/万方直连 API 推迟到 v2 版本（无公开 API，爬虫风险高）

### 3. 框架 Agent（Outline Agent）
- **输入：** 论文题目 + 文献列表 + 学科类型（自动识别）
- **输出：** 漏斗结构的章节树（JSON），每节含写作要点
- **默认结构：**
  ```
  第一章 绪论（背景→研究现状→问题→意义→论文结构）
  第二章 理论基础 / 文献综述
  第三章 研究设计 / 研究方法
  第四章 结果与分析
  第五章 结论与展望
  ```
- **前端交互：** 支持拖拽调整章节顺序、增删小节

### 4. 扩写 Agent（Expand Agent）
- **输入：** 用户自写的英文小论文（PDF/txt 上传）+ 已确定大纲
- **扩写流水线（ExpandPipeline）：**
  1. 解析小论文结构（研究问题 / 方法 / 结论）
  2. 将小论文内容映射到大纲各章节
  3. 将核心内容翻译为中文学术语言
  4. 识别缺口章节（如绪论、文献综述）→ 标记交给写作 Agent 补写
  5. 按章节并行分发给写作 Agent
- **输出：** 各章节初稿

### 5. 写作 Agent（Write Agent）
- **输入：** 章节标题 + 写作要点 + 相关文献 + 会话上下文
- **输出：** 该章节中文学术正文，含引用标注
- 每个章节在独立的任务沙箱（Promise Pool 槽位）中运行

### 6. 对话 Agent（Chat Agent）
- **定位：** 兜底对话 Agent，当用户消息未命中上述任何技能 Agent 时自动触发
- **输入：** 用户原始消息 + 当前论文上下文（题目、大纲、文献数量等）
- **输出：** 自由对话回复，支持 SSE 流式 + thinking 展示
- **能力：** 回答论文写作相关问题（格式规范、学术建议、写作技巧等），也可应对通用闲聊并适时引导回论文写作
- **服务对象：** 本科生、硕士生、博士生及各类论文写作者
- **模型选择：** 首选 Kimi-K2.5（对话流畅、知识面广），备选 Qwen3.5-Plus
- **触发规则：** 规划器 LLM 判断 intent=chat，或 fast path 兜底

---

## 沙箱与记忆系统

### 双层沙箱架构

| 沙箱层 | 技术方案 | 使用场景 |
|--------|---------|---------|
| 代码执行沙箱 | Vercel Sandbox（Firecracker microVM） | 理工科数据分析、图表生成（Python 3.13） |
| 任务并行隔离 | p-limit 并发池（并发数可配置，默认 5） | 多 Skill Agent 同时执行，互不干扰 |

### 会话记忆系统（v1 — 短期，会话内）

```
Upstash Redis Hash: session:{sessionId}
  ├── thesis_title        论文题目
  ├── research_question   研究问题
  ├── outline_json        章节树 JSON
  ├── references          已确认文献列表
  ├── progress            各章节进度（pending/generating/done/error）
  └── messages[]          对话历史（滚动窗口，保留最近 20 条）

TTL：7 天（用户可导出延长）
```

每个 Skill Agent 执行前，规划器从 Redis 注入当前论文上下文，确保各章节风格一致、前后连贯。

### 长期记忆（v2 — 付费高级功能，接口预留）

```typescript
interface UserProfile {
  writingStyle: string;      // 写作风格偏好
  pastTheses: ThesisMeta[];  // 历史论文元数据
  preferredModels: ModelConfig; // 个人模型偏好
}
// 存储于 Postgres，v2 激活
```

---

## 完整请求数据流

```
用户输入
  → POST /api/planner
      ① 从 Redis 加载会话上下文
      ② 规划器 LLM 识别意图 → 输出 TaskPlan JSON
      ③ 按 DAG 依赖顺序调度任务
  → Promise 并发池并行执行各任务
      → SSE 流式推送 → 前端实时渲染各章节内容
  → 用户确认
      → POST /api/export → 生成 .docx / .pdf / Markdown
```

---

## 错误处理策略

| 异常场景 | 处理方式 |
|---------|---------|
| LLM 超时 / 调用失败 | 自动切换至路由表中的备选模型 |
| Skill Agent 执行失败 | 其余章节继续生成；失败章节标红提示用户重试 |
| 文献搜索无结果 | 降级为 LLM 推荐文献方向；提示用户手动补充 |
| Vercel Sandbox 超时 | 标记任务失败；用户可选择跳过代码执行 |
| PDF 解析失败 | 提示重新上传或手动粘贴文本内容 |
| Redis 连接异常 | 降级为内存缓存；提示用户及时导出 |

---

## 文档导出流水线

```
各章节 Markdown 树
  → docx.js → .docx（含论文格式模板）
  → Puppeteer → .pdf
  → 前端直接渲染 → Markdown 预览
```

---

## 项目目录结构

```
paper-agent/
├── app/
│   ├── (web)/
│   │   ├── page.tsx                    # 主页
│   │   └── thesis/[id]/                # 论文编辑器页面
│   │       ├── page.tsx
│   │       └── components/
│   │           ├── ChatPanel.tsx       # AI 对话面板
│   │           ├── OutlinePanel.tsx    # 大纲面板
│   │           └── EditorPanel.tsx     # 编辑器面板
│   └── api/
│       ├── planner/route.ts            # 规划器 Agent 入口
│       ├── skills/
│       │   ├── topic/route.ts
│       │   ├── reference/route.ts
│       │   ├── outline/route.ts
│       │   ├── expand/route.ts
│       │   ├── write/route.ts
│       │   └── chat/route.ts
│       ├── upload/route.ts             # PDF 上传解析
│       └── export/route.ts             # .docx / .pdf 导出
├── lib/
│   ├── llm/
│   │   ├── router.ts                   # LLM 路由（配置驱动）
│   │   └── providers.ts                # Claude/Gemini/Qwen 封装
│   ├── agents/
│   │   ├── planner.ts                  # 规划器：意图识别 + DAG 分解
│   │   ├── topic.ts
│   │   ├── reference.ts
│   │   ├── outline.ts
│   │   ├── expand.ts
│   │   ├── write.ts
│   │   └── chat.ts
│   ├── sandbox/
│   │   └── pool.ts                     # p-limit 并发池 + Vercel Sandbox 封装
│   ├── memory/
│   │   └── session.ts                  # Redis 会话上下文管理
│   ├── parsers/
│   │   └── pdf.ts                      # PDF 文本提取
│   └── export/
│       └── document.ts                 # .docx + .pdf 生成
├── config/
│   └── llm-routing.ts                  # 路由配置表（可热更新）
└── docs/plans/
    ├── 2026-03-08-paper-agent-design.md       # 英文设计文档
    ├── 2026-03-08-paper-agent-design-zh.md    # 中文设计文档（本文件）
    └── 2026-03-08-paper-agent-implementation.md # 实现计划
```

---

## 技术栈汇总

| 层级 | 技术选型 | 说明 |
|------|---------|------|
| 前端框架 | Next.js 15 + TailwindCSS | App Router，流式 SSE 渲染 |
| 后端 | Next.js Route Handlers | 统一 Vercel 部署，无需独立服务器 |
| LLM 调用 | Vercel AI SDK | 多 Provider 统一封装，支持 streaming |
| 代码沙箱 | Vercel Sandbox | Firecracker microVM 硬件级隔离 |
| 任务并发 | p-limit | Promise 并发池 |
| 会话记忆 | Upstash Redis | Serverless Redis，Vercel 原生集成 |
| 数据库 | Neon Postgres（Vercel） | 论文数据持久化 |
| 文件存储 | Vercel Blob | PDF 上传、论文草稿存储 |
| 文档导出 | docx.js + Puppeteer | 生成 .docx 和 .pdf |
| 文献搜索 | Semantic Scholar + CrossRef API | 免费稳定的英文学术文献 |
| PDF 解析 | pdf-parse | 解析用户上传文献 / 小论文 |

---

## 推迟到 v2 的功能

- 知网 / 万方 API 直连集成
- 长期用户记忆（写作风格、历史论文）— 付费高级功能
- 硕士 / 博士论文支持（更深度的研究，更长的篇幅）
- MCP Connector 集成
- 定时任务与权限安全体系
