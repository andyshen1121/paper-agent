import { z } from 'zod'
import { getProvider } from '@/lib/llm/providers'
import { llmRouter } from '@/lib/llm/router'
import { ThesisContext } from '@/lib/memory/session'
import { safeGenerateObject } from '@/lib/llm/generate'
import { LanguageModel } from 'ai'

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
    input: z.record(z.string(), z.unknown()),
    dependsOn: z.array(z.string()),
    sandbox: z.enum(['code', 'task']),
  }))
})

export class PlannerAgent {
  private shouldUseFastPath(userMessage: string): boolean {
    const message = userMessage.toLowerCase()
    return /你是什么模型|什么模型|哪个模型|who are you|what model|你是谁|帮助|help|导出|export|docx|markdown|扩写|小论文|pdf|paper|文献|reference|semantic scholar|crossref|大纲|框架|outline|章节结构|写|正文|章节|生成内容|write|draft/.test(
      message
    )
  }

  private buildRuleBasedPlan(userMessage: string, context: ThesisContext): TaskPlan {
    const message = userMessage.toLowerCase()

    // Non-workflow/meta questions should not crash planner.
    if (
      /你是什么模型|什么模型|哪个模型|who are you|what model|你是谁|帮助|help/.test(message)
    ) {
      return { intent: 'topic', tasks: [] }
    }

    const createTask = (skill: SkillName, input: Record<string, unknown> = {}): AgentTask => ({
      id: `fallback-${skill}`,
      skill,
      input,
      dependsOn: [],
      sandbox: 'task',
    })

    if (/导出|export|docx|markdown/.test(message)) {
      return { intent: 'export', tasks: [createTask('export')] }
    }

    if (/扩写|小论文|pdf|paper/.test(message)) {
      return { intent: 'expand', tasks: [createTask('expand')] }
    }

    if (/文献|reference|semantic scholar|crossref/.test(message)) {
      return { intent: 'reference', tasks: [createTask('reference')] }
    }

    if (/大纲|框架|outline|章节结构/.test(message)) {
      return { intent: 'outline', tasks: [createTask('outline')] }
    }

    if (/写|正文|章节|生成内容|write|draft/.test(message)) {
      return { intent: 'write', tasks: [createTask('write')] }
    }

    if (!context.thesis_title) {
      return { intent: 'topic', tasks: [createTask('topic', { direction: userMessage })] }
    }

    const outlineChapters = (context.outline as { chapters?: unknown[] }).chapters
    if (!outlineChapters?.length) {
      return { intent: 'outline', tasks: [createTask('outline')] }
    }

    return { intent: 'write', tasks: [createTask('write')] }
  }

  async plan(userMessage: string, context: ThesisContext): Promise<TaskPlan> {
    if (this.shouldUseFastPath(userMessage)) {
      return this.buildRuleBasedPlan(userMessage, context)
    }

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
- Outline chapters: ${Object.keys(context.outline).length > 0 ? 'set' : 'not set'}
- References count: ${context.references.length}
- Progress: ${JSON.stringify(context.progress)}

Rules:
- dependsOn must reference task ids in the same plan
- Tasks with empty dependsOn run in parallel immediately
- sandbox "code" for data analysis execution, "task" for all others
- Keep tasks minimal (YAGNI)`

    try {
      const object = await safeGenerateObject({
        model: model as LanguageModel,
        schema: TaskPlanSchema,
        system: systemPrompt,
        prompt: userMessage,
        maxOutputTokens: 600,
        timeoutMs: 12000,
        fallbackToText: false,
      })
      return object as TaskPlan
    } catch (primaryError) {
      const fallbackId = llmRouter.getFallbackModelId('planner')
      const fallbackModel = getProvider(fallbackId)
      try {
        const object = await safeGenerateObject({
          model: fallbackModel as LanguageModel,
          schema: TaskPlanSchema,
          system: systemPrompt,
          prompt: userMessage,
          maxOutputTokens: 600,
          timeoutMs: 12000,
          fallbackToText: false,
        })
        return object as TaskPlan
      } catch (fallbackError) {
        console.error('Planner structured generation failed, fallback to rule-based plan.', {
          primaryError: primaryError instanceof Error ? primaryError.message : String(primaryError),
          fallbackError: fallbackError instanceof Error ? fallbackError.message : String(fallbackError),
        })
        return this.buildRuleBasedPlan(userMessage, context)
      }
    }
  }
}

export const plannerAgent = new PlannerAgent()
