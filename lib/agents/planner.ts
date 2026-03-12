import { z } from 'zod'
import { llmRouter } from '@/lib/llm/router'
import { ThesisContext } from '@/lib/memory/session'

export type SkillName = 'topic' | 'reference' | 'outline' | 'expand' | 'write' | 'export' | 'chat'
export type SandboxType = 'code' | 'task'

export interface AgentTask {
  id: string
  skill: SkillName
  input: Record<string, unknown>
  instruction?: string  // 仅 chat skill 使用，planner 注入的引导指令（不对用户可见）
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
    instruction: z.string().optional(),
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

在路由到具体 skill 之前，先检查前置条件是否满足。不满足时一律路由到 chat。

chat 任务格式（前置条件失败时）：
- input：用户的原始消息（原文保留，不要修改）
- instruction：给 chat agent 的引导指令（告诉它应该引导用户做什么）

示例：
{"intent":"chat","tasks":[{"id":"t1","skill":"chat","input":{"message":"<用户原始消息>"},"instruction":"用户想生成大纲，但尚未确认论文题目。请引导用户从候选题目中选择一个，告知用户直接输入"确认第X个题目"或"就用这个题目"即可完成确认。不要自行生成大纲内容。","dependsOn":[],"sandbox":"task"}]}

前置条件表：

| 用户意图 | 前置条件 | instruction 内容（引导指令） |
|---------|---------|-------------------------------|
| outline（生成大纲） | 论文题目已设定 AND 用户在历史消息中明确确认过题目（说过"确认/选择/就用/用这个/用第X个"等） | "用户想生成大纲，但尚未明确确认论文题目。请告知用户：系统已推荐候选题目，需要用户输入'确认第X个'或'就用这个题目'来明确选定后，才能生成大纲。不要自行生成大纲。" |
| outline（生成大纲） | 论文题目已设定（但未经用户确认） | 同上 |
| outline（生成大纲） | 论文题目未设定 | "用户想生成大纲，但还没有论文题目。请引导用户先使用选题工具确定研究方向，输入'帮我推荐论文题目'即可开始。不要自行生成大纲。" |
| reference（搜索文献） | 论文题目已设定 | 无需引导，直接路由 reference |
| reference（搜索文献） | 论文题目未设定 | "用户想搜索文献，但还没有论文题目。请引导用户先确定选题，再搜索相关文献。不要自行列举文献。" |
| write（写正文） | 题目已设定 AND 大纲已生成 | 无需引导，直接路由 write |
| write（写正文） | 题目未设定 OR 大纲未生成 | "用户想写正文，但前置步骤未完成。请说明需要先完成：①确认题目 ②生成大纲，再生成正文。告知用户当前缺少哪个步骤。不要自行撰写正文。" |

**题目确认判断规则**：检查历史用户消息中是否出现过"确认/选择/就用/用这个/用第X/我要用/我选"等表示明确选定的表达。仅凭题目已设定不能视为已确认。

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
