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
- Outline chapters: ${Object.keys(context.outline).length > 0 ? 'set' : 'not set'}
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
