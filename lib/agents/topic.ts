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

推荐最佳题目作为 confirmed_title，并给出核心研究问题（research_question）。

要求：
1. 题目具体可操作，避免过于宏观
2. 适合本科生水平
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
