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
- chat: 兜底对话（闲聊、提问、格式疑问、写作建议等不属于上述技能的任何内容）

当前论文上下文：
- 论文题目：${context.thesis_title || '【未设定】'}
- 研究问题：${context.research_question || '【未设定】'}
- 大纲章节：
${outlineInfo}
- 参考文献数量：${context.references.length}
- 写作进度：${JSON.stringify(context.progress)}

意图判断规则（严格按顺序，先匹配到的规则立即生效，不再继续判断）：
1. 用户提到"文献/参考文献/检索/搜索/查找/找文献/相关文献/文献综述（作为搜索请求而非章节名）" → intent=reference，input 必须填 {"query":"用户提到的研究方向或关键词"}
   - 反例：用户说"生成文献综述这一节" → 这是写正文，走规则3（write）
   - 正例："帮我搜索相关文献"、"找一些参考文献"、"查找量子计算的文献"、"搜一下文献" → 全部走 reference
   - 即使论文题目未设定，只要用户明确请求文献检索，必须走 reference，不走 topic
2. 用户提到"研究方向/选题/推荐题目/确定题目/帮我选题/我的研究方向是/我想研究" → intent=topic
3. 用户提到"大纲/框架/章节结构/生成大纲" → intent=outline
4. 用户提到"生成/写" + 具体章节名（绪论/背景/结论/综述/方法/分析/展望/文献综述）→ intent=write
5. 用户提到"小论文/扩写/paper/英文论文" → intent=expand
6. 论文题目为【未设定】且用户描述研究方向（但未涉及文献检索）→ intent=topic
7. 大纲为 NOT SET 且用户要生成具体章节内容 → intent=outline（需先有大纲）
8. 以上规则都不匹配时 → intent=chat，input={"message":"用户原始消息"}（兜底对话）

write 技能的 input 规则（严格遵守）：
- 用户要求生成某个具体章节时，必须在 input 中填写 "section_id"，值为上面大纲中对应的 id
- 例如用户说"生成绪论的研究背景"，匹配大纲中的 "ch1-1"，则 input={"section_id":"ch1-1"}
- 如果用户说"生成第一章"（整章），为该章下每个小节各创建一个 write task，每个 task 的 section_id 不同
- 如果用户说"生成全文/生成所有正文"，不填 section_id（空 input），系统会自动生成所有未完成章节

请输出 JSON，格式：{"intent":"skill名","tasks":[{"id":"t1","skill":"write","input":{"section_id":"ch1-1"},"dependsOn":[],"sandbox":"task"}]}`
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
