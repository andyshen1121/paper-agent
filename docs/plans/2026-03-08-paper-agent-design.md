# Paper Agent — System Design

**Date:** 2026-03-08
**Status:** Approved

---

## Overview

A web-based AI agent system that helps Chinese undergraduate students write graduation theses. The system covers the full writing pipeline: topic selection → reference collection → outline planning → small-to-large paper expansion → content generation.

**Target users:** Chinese undergraduate students (cross-disciplinary)
**Interface:** Web App (Next.js)
**Language:** TypeScript

---

## Core Features (Priority Order)

1. **Topic Agent** — Help users determine thesis topic and research question
2. **Reference Agent** — Collect references via web search + PDF upload + LLM assistance
3. **Outline Agent** — Generate funnel-structured chapter/section framework
4. **Expand Agent** — Expand user's own English small paper into a full Chinese thesis
5. **Write Agent** — Fill content for each section in Chinese academic style

---

## Architecture

### Overall System

```
┌─────────────────────────────────────────────────────────┐
│                     Web App (Next.js)                    │
│         Streaming UI · SSE / WebSocket · 论文编辑器       │
└────────────────────┬────────────────────────────────────┘
                     │ HTTP / SSE
┌────────────────────▼────────────────────────────────────┐
│                  API Layer (Next.js Route Handlers)      │
│         路由鉴权 · 会话管理 · 文件上传 · 流式输出          │
└────────────────────┬────────────────────────────────────┘
                     │
┌────────────────────▼────────────────────────────────────┐
│              Planner Agent (LLM Router)                  │
│   意图识别 → 任务分解(DAG) → Skill路由 → 并行调度 → 聚合  │
└──┬─────────┬──────────┬─────────┬──────────┬────────────┘
   │         │          │         │          │
┌──▼──┐ ┌───▼──┐ ┌──────▼─┐ ┌───▼──┐ ┌────▼────┐
│Topic│ │ Ref  │ │Outline │ │Expand│ │ Write   │
│Agent│ │Agent │ │ Agent  │ │Agent │ │ Agent   │
└──┬──┘ └───┬──┘ └──────┬─┘ └───┬──┘ └────┬────┘
   │         │          │         │          │
┌──▼─────────▼──────────▼─────────▼──────────▼────────────┐
│                  Sandbox Pool                            │
│   代码执行: Vercel Sandbox  ·  任务并行: p-limit Pool      │
└────────────────────┬────────────────────────────────────┘
                     │
┌────────────────────▼────────────────────────────────────┐
│              Infrastructure Layer (Vercel)               │
│  Upstash Redis (会话) · Neon Postgres (数据) · Blob (文件)│
│  AI SDK: Claude / Gemini / Qwen (配置化路由)             │
└─────────────────────────────────────────────────────────┘
```

---

## Planner Agent & LLM Router

### Task Plan Format (DAG)

```typescript
interface TaskPlan {
  intent: "topic" | "reference" | "outline" | "expand" | "write" | "export";
  tasks: Task[];
}

interface Task {
  id: string;
  skill: SkillAgent;
  input: Record<string, unknown>;
  dependsOn: string[];       // empty = run immediately in parallel
  sandbox: "code" | "task"; // code = Vercel Sandbox, task = Promise Pool
}
```

### Typical Execution Flow

```
Planner →
  [Task-1: Topic]                          no deps, immediate
  [Task-2: Reference] dependsOn: Task-1
  [Task-3: Outline]   dependsOn: Task-1    parallel with Task-2
  [Task-4: Expand]    dependsOn: Task-2, Task-3
  [Task-5~N: Write]   dependsOn: Task-4    parallel per chapter
```

### LLM Routing Table (fully configurable)

| Task Type | Primary Model | Fallback Model | Reason |
|-----------|--------------|----------------|--------|
| Planner / reasoning | Claude Sonnet | GPT-4o | Long-context reasoning |
| Chinese writing (Write) | Qwen-Max | DeepSeek-V3 | Chinese academic quality |
| Reference search | Gemini Pro | Claude | Grounding / web search |
| Outline generation | Claude / Qwen | — | Structured output |
| Small paper parsing (Expand) | Claude | GPT-4o | Long doc understanding |

- All primary and fallback models are configurable via `config/llm-routing.ts`
- Fallback chain: primary → fallback → Claude Sonnet (final fallback)
- Implemented via Vercel AI SDK (unified multi-provider interface)

---

## Five Skill Agents

### 1. Topic Agent
- Input: user's research interest / major / direction
- Output: 3-5 candidate titles + confirmed thesis title + Research Question
- Process: LLM generates options → user selects → refined with follow-up Q&A

### 2. Reference Agent
- Input: thesis title + Research Question
- Parallel execution:
  - ① Semantic Scholar API + CrossRef API (free, stable English literature)
  - ② LLM (Gemini/Qwen) recommends Chinese literature directions (user fetches from CNKI manually)
  - ③ User-uploaded PDFs → parsed with pdf-parse → metadata extracted
- Output: structured reference list in GB/T 7714 format + BibTeX
- Note: Direct CNKI API deferred to v2 (no public API, scraping risk)

### 3. Outline Agent
- Input: thesis title + reference list + discipline type (auto-detected)
- Output: funnel-structured JSON chapter tree with writing notes per section
- Default structure:
  ```
  Chapter 1: Introduction (background → state of art → problem → significance → structure)
  Chapter 2: Theoretical Foundation / Literature Review
  Chapter 3: Research Design / Methodology
  Chapter 4: Results & Analysis
  Chapter 5: Conclusion & Future Work
  ```
- Frontend: draggable chapter reordering, add/remove sections

### 4. Expand Agent (ExpandPipeline)
- Input: user's own English small paper (PDF/txt upload) + confirmed outline
- Pipeline:
  1. Parse small paper structure (problem / method / conclusion)
  2. Map content to outline chapters
  3. Translate core content to Chinese academic language
  4. Identify gap chapters (e.g., intro, lit review) → mark for Write Agent
  5. Dispatch each chapter to Write Agent in parallel
- Output: chapter drafts

### 5. Write Agent
- Input: chapter title + writing notes + relevant references + session context
- Output: chapter body in Chinese academic style with inline citations
- Each chapter runs in an isolated task sandbox (Promise Pool slot)

---

## Sandbox & Memory

### Dual-Layer Sandbox

| Layer | Technology | Use Case |
|-------|-----------|----------|
| Code execution | Vercel Sandbox (Firecracker microVM) | Python 3.13 data analysis, chart generation |
| Task isolation | p-limit Promise Pool (configurable concurrency, default 5) | Parallel Skill Agent execution |

### Session Memory (v1 — short-term)

```
Upstash Redis Hash: session:{sessionId}
  ├── thesis_title
  ├── research_question
  ├── outline_json         (chapter tree JSON)
  ├── references           (confirmed reference list)
  ├── progress             (per-chapter status)
  └── messages[]           (rolling window, last 20 turns)

TTL: 7 days (user can export to extend)
```

Every Skill Agent receives current thesis context from Redis before execution, ensuring style consistency across chapters.

### Long-term Memory (v2 — premium feature, interface reserved)

```typescript
interface UserProfile {
  writingStyle: string;
  pastTheses: ThesisMeta[];
  preferredModels: ModelConfig;
}
// Stored in Postgres, activated in v2
```

---

## Data Flow

```
User input
  → POST /api/planner
      ① Load session context from Redis
      ② Planner LLM → TaskPlan JSON
      ③ Schedule tasks by DAG order
  → Promise Pool parallel execution
      → SSE stream → frontend real-time rendering
  → User confirms
      → POST /api/export → .docx / .pdf / Markdown
```

---

## Error Handling

| Scenario | Strategy |
|----------|----------|
| LLM timeout / error | Auto-switch to fallback model per routing table |
| Skill Agent failure | Continue other chapters; mark failed chapter red; allow retry |
| No reference results | Degrade to LLM-suggested directions; prompt user to supplement |
| Vercel Sandbox timeout | Mark task failed; user can skip code execution |
| PDF parse failure | Prompt re-upload or manual text paste |
| Redis connection error | Degrade to in-memory cache; warn user to export promptly |

---

## Document Export

```
Chapter Markdown tree
  → docx.js → .docx (with thesis format template)
  → Puppeteer → .pdf
  → Frontend direct render → Markdown
```

---

## Project Structure

```
paper-agent/
├── app/
│   ├── (web)/
│   │   ├── page.tsx
│   │   └── thesis/[id]/
│   └── api/
│       ├── planner/route.ts
│       ├── skills/
│       │   ├── topic/route.ts
│       │   ├── reference/route.ts
│       │   ├── outline/route.ts
│       │   ├── expand/route.ts
│       │   └── write/route.ts
│       └── export/route.ts
├── lib/
│   ├── llm/
│   │   ├── router.ts           # LLM routing (model config-driven)
│   │   └── providers.ts        # Claude/Gemini/Qwen wrappers via AI SDK
│   ├── agents/
│   │   ├── planner.ts
│   │   ├── topic.ts
│   │   ├── reference.ts
│   │   ├── outline.ts
│   │   ├── expand.ts
│   │   └── write.ts
│   ├── sandbox/
│   │   └── pool.ts             # p-limit pool + Vercel Sandbox wrapper
│   ├── memory/
│   │   └── session.ts          # Redis session context management
│   └── export/
│       └── document.ts         # .docx + .pdf generation
├── config/
│   └── llm-routing.ts          # routing table (hot-swappable)
└── docs/plans/
    └── 2026-03-08-paper-agent-design.md
```

---

## Technology Stack Summary

| Layer | Choice | Notes |
|-------|--------|-------|
| Frontend | Next.js 15 + TailwindCSS | App Router, streaming SSE |
| Backend | Next.js Route Handlers | Unified Vercel deployment |
| LLM | Vercel AI SDK | Multi-provider, streaming |
| Code sandbox | Vercel Sandbox | Firecracker microVM |
| Task concurrency | p-limit | Promise Pool |
| Session memory | Upstash Redis | Serverless, Vercel-native |
| Database | Neon Postgres (Vercel) | Thesis data persistence |
| File storage | Vercel Blob | PDF upload, draft storage |
| Export | docx.js + Puppeteer | .docx and .pdf |
| Reference search | Semantic Scholar + CrossRef API | Free, stable |
| PDF parsing | pdf-parse | User uploads |

---

## Deferred to v2

- Direct CNKI / Wanfang API integration
- Long-term user memory (writing style, history) — premium paid feature
- Master's / PhD thesis support (deeper research, longer content)
- MCP connector integration
- Scheduled tasks and permission/security layer
