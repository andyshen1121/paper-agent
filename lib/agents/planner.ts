import { z } from 'zod'
import { llmRouter } from '@/lib/llm/router'
import { ThesisContext } from '@/lib/memory/session'

export type SkillName = 'topic' | 'reference' | 'outline' | 'expand' | 'write' | 'export' | 'chat'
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
  intent: z.enum(['topic', 'reference', 'outline', 'expand', 'write', 'export', 'chat']),
  tasks: z.array(z.object({
    id: z.string(),
    skill: z.enum(['topic', 'reference', 'outline', 'expand', 'write', 'export', 'chat']),
    input: z.record(z.string(), z.unknown()),
    dependsOn: z.array(z.string()),
    sandbox: z.enum(['code', 'task']),
  }))
})

export class PlannerAgent {
  /**
   * Fast path 仅处理无歧义的元问题和导出，其他全部走 LLM 路由
   */
  private shouldUseFastPath(userMessage: string): boolean {
    const message = userMessage.toLowerCase()
    return /你是什么模型|什么模型|哪个模型|who are you|what model|你是谁|帮助|help|导出|export|docx/.test(message)
  }

  private buildRuleBasedPlan(userMessage: string): TaskPlan {
    const message = userMessage.toLowerCase()

    const createTask = (skill: SkillName, input: Record<string, unknown> = {}): AgentTask => ({
      id: `fallback-${skill}`,
      skill,
      input,
      dependsOn: [],
      sandbox: 'task',
    })

    if (/你是什么模型|什么模型|哪个模型|who are you|what model|你是谁|帮助|help/.test(message)) {
      return { intent: 'chat', tasks: [createTask('chat', { message: userMessage })] }
    }

    if (/导出|export|docx/.test(message)) {
      return { intent: 'export', tasks: [createTask('export')] }
    }

    return { intent: 'chat', tasks: [createTask('chat', { message: userMessage })] }
  }

  private buildSystemPrompt(context: ThesisContext): string {
    // 构建大纲摘要（包含小节 id 和标题，方便 LLM 匹配 section_id）
    let outlineInfo = 'NOT SET'
    const chapters = (context.outline as { chapters?: Array<{ id: string; title: string; sections?: Array<{ id: string; title: string }> }> }).chapters
    if (chapters?.length) {
      const lines: string[] = []
      for (const ch of chapters) {
        lines.push(`${ch.id}: ${ch.title}`)
        if (ch.sections?.length) {
          for (const sec of ch.sections) {
            lines.push(`  ${sec.id}: ${sec.title}`)
          }
        }
      }
      outlineInfo = lines.join('\n')
    }

    return `你是一个中国本科毕业论文写作的规划器（Planner）。
根据用户消息和当前论文上下文，判断用户意图并分解为任务。

可用技能（skill）：
- topic: 确定论文题目和研究问题（选题、推荐题目、确定研究方向）
- reference: 收集学术参考文献（文献检索、参考文献推荐）
- outline: 生成章节大纲框架（大纲、框架、章节结构）
- write: 为具体章节生成正文内容（写正文、生成某章某节的内容）
- expand: 将英文小论文扩展为完整中文毕业论文（小论文扩写）
- export: 导出论文为 docx/pdf
- chat: 兜底对话、流程引导（闲聊、提问、前置条件未满足时的主动引导）

当前论文上下文：
- 论文题目：${context.thesis_title || '【未设定】'}
- 研究问题：${context.research_question || '【未设定】'}
- 大纲章节：
${outlineInfo}
- 参考文献数量：${context.references.length}
- 写作进度：${JSON.stringify(context.progress)}

## 前置条件检查（优先于一切意图规则）

在路由到具体 skill 之前，先检查前置条件是否满足。不满足时一律路由到 chat 引导用户：

| 用户意图 | 前置条件 | 前置条件未满足时的 chat 引导内容 |
|---------|---------|-------------------------------|
| reference（搜索文献） | 论文题目已设定 | "您还没有确定论文题目，建议先使用【选题】功能确定研究方向和题目，再搜索相关文献。需要我帮您推荐题目吗？" |
| outline（生成大纲） | 论文题目已设定 | "生成大纲需要先确定论文题目。需要我帮您推荐几个选题方向吗？" |
| write（写正文） | 论文题目已设定 AND 大纲已生成 | 题目未设定："请先确定论文题目，再生成大纲，然后才能写正文。" / 仅大纲未设定："请先生成论文大纲，再生成正文内容。需要现在生成大纲吗？" |

chat 引导任务的 input 格式：{"message": "引导话术"}

## 意图判断规则（前置条件通过后，按顺序匹配）

1. 用户提到"文献/参考文献/检索/搜索/查找/找文献/相关文献"（作为检索请求）
   - 前置条件满足（题目已设定）→ intent=reference，input={"query":"用户提到的研究方向或关键词"}
   - 前置条件不满足（题目未设定）→ intent=chat，引导先选题
   - 反例：用户说"生成文献综述这一节" → 这是写正文（write），不是搜索

2. 用户提到"研究方向/选题/推荐题目/确定题目/帮我选题/我的研究方向是/我想研究"
   → intent=topic（无前置条件限制）

3. 用户提到"大纲/框架/章节结构/生成大纲"
   - 前置条件满足 → intent=outline
   - 前置条件不满足 → intent=chat，引导先选题

4. 用户提到"生成/写" + 具体章节名（绪论/背景/结论/综述/方法/分析/展望/文献综述）
   - 前置条件满足 → intent=write
   - 前置条件不满足 → intent=chat，引导补全前置步骤

5. 用户提到"小论文/扩写/paper/英文论文" → intent=expand（无前置条件限制）

6. 论文题目为【未设定】且用户描述研究方向（未涉及文献检索）→ intent=topic

7. 大纲为 NOT SET 且用户要生成具体章节内容 → intent=chat，引导先生成大纲

8. 以上规则都不匹配 → intent=chat，input={"message":"用户原始消息"}

## write 技能的 input 规则

- 生成具体章节：input={"section_id":"ch1-1"}（值来自上方大纲 id）
- 生成整章：为该章下每个小节各创建一个 write task，section_id 各不同
- 生成全文：空 input {}，系统自动生成所有未完成章节

请输出 JSON，格式：{"intent":"skill名","tasks":[{"id":"t1","skill":"chat","input":{"message":"引导话术"},"dependsOn":[],"sandbox":"task"}]}`
  }

  async plan(userMessage: string, context: ThesisContext): Promise<TaskPlan> {
    if (this.shouldUseFastPath(userMessage)) {
      return this.buildRuleBasedPlan(userMessage)
    }

    const apiKey = process.env.ALIYUN_CODING_API_KEY
    const baseURL = 'https://coding.dashscope.aliyuncs.com/v1'
    const primaryModelId = llmRouter.getModelId('planner')
    const fallbackModelId = llmRouter.getFallbackModelId('planner')
    const systemPrompt = this.buildSystemPrompt(context)

    // 仅取 user 角色的历史消息，帮助 planner 理解多轮意图（如"继续写下一节"）
    const historyMessages = context.messages
      .filter(m => m.role === 'user')
      .map(m => ({ role: 'user' as const, content: m.content }))

    for (const modelId of [primaryModelId, fallbackModelId]) {
      try {
        const res = await fetch(`${baseURL}/chat/completions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: modelId,
            messages: [
              { role: 'system', content: systemPrompt },
              ...historyMessages,
              { role: 'user', content: userMessage },
            ],
            max_tokens: 600,
            enable_thinking: false,
            response_format: { type: 'json_object' },
          }),
          signal: AbortSignal.timeout(12000),
        })

        if (!res.ok) {
          console.error(`[planner] ${modelId} HTTP ${res.status}`)
          continue
        }

        const data = await res.json() as {
          choices?: Array<{ message?: { content?: string } }>
        }
        const content = data.choices?.[0]?.message?.content
        if (!content) continue

        const parsed = JSON.parse(content)
        return TaskPlanSchema.parse(parsed)
      } catch (err) {
        console.error(`[planner] ${modelId} failed:`, err instanceof Error ? err.message : err)
      }
    }

    console.error('[planner] all models failed, using rule-based fallback')
    return this.buildRuleBasedPlan(userMessage)
  }
}

export const plannerAgent = new PlannerAgent()
