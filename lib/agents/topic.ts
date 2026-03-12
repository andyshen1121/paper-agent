import { z } from 'zod'
import { getProvider } from '@/lib/llm/providers'
import { llmRouter } from '@/lib/llm/router'
import { safeGenerateObject } from '@/lib/llm/generate'
import { LanguageModel } from 'ai'

export interface TopicInput {
  direction: string
  major?: string
  discipline?: 'STEM' | 'humanities' | 'social_science' | 'other'
  existing_title?: string
  conversation_history?: string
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
    title: z.string().catch('未命名题目'),
    angle: z.string().catch('研究角度待补充'),
    feasibility: z.string().catch('中'),
    innovation: z.string().catch('创新点待补充'),
  })).catch([]),
  confirmed_title: z.string().catch(''),
  research_question: z.string().catch(''),
})

function buildHeuristicTopic(input: TopicInput): TopicOutput {
  const direction = input.direction.trim() || '该研究方向'
  const base = direction.replace(/[。！？!?\n\r]/g, ' ').trim()
  const candidates = [
    {
      title: `${base}的现状与优化路径研究`,
      angle: '聚焦现状分析与可执行改进策略',
      feasibility: '高',
      innovation: '结合本地场景提出可落地方案',
    },
    {
      title: `基于案例比较的${base}影响因素研究`,
      angle: '采用案例比较识别关键影响变量',
      feasibility: '中',
      innovation: '引入跨案例对照提升解释力',
    },
    {
      title: `${base}的评价指标体系与实证分析`,
      angle: '构建指标体系并进行小样本实证验证',
      feasibility: '中',
      innovation: '将规范化指标与应用场景结合',
    },
  ]

  return {
    candidates,
    confirmed_title: candidates[0].title,
    research_question: `在当前约束条件下，如何系统评估并优化"${base}"？`,
  }
}

export function buildTopicStreamPrompt(input: TopicInput): string {
  const historyBlock = input.conversation_history
    ? `\n多轮对话记忆（按时间顺序）：\n${input.conversation_history}\n`
    : ''

  return `请帮助一位${input.major || ''}专业的学生确定论文主题。

研究方向/兴趣：${input.direction}
学科类型：${input.discipline || '未指定'}
${input.existing_title ? `已有题目草稿：${input.existing_title}` : ''}${historyBlock}

请生成 3-5 个候选论文题目，每个包含：研究角度、可行性（高/中/低）和创新点。

最后在回答末尾，使用如下固定格式单独输出（必须严格遵守格式，不要添加任何修饰）：

最终推荐题目：【在此填写最佳题目全文，不要加括号或引号】
核心研究问题：【在此填写研究问题全文，不要加括号或引号】`
}

/** Extract structured fields from the streamed text response */
export function extractTopicFromText(text: string): { confirmed_title: string; research_question: string } {
  const titleMatch = text.match(/最终推荐题目\s*[：:]\s*【?(.+?)】?\s*(?:\n|$)/)
  const questionMatch = text.match(/核心研究问题\s*[：:]\s*【?(.+?)】?\s*(?:\n|$)/)
  return {
    confirmed_title: (titleMatch?.[1] ?? '').trim(),
    research_question: (questionMatch?.[1] ?? '').trim(),
  }
}

export class TopicAgent {
  async run(input: TopicInput): Promise<TopicOutput> {
    const modelId = llmRouter.getModelId('topic')
    const model = getProvider(modelId)

    const historyBlock = input.conversation_history
      ? `\n多轮对话记忆（按时间顺序）：\n${input.conversation_history}\n`
      : ''

    const prompt = `请帮助一位${input.major || ''}专业的本科生确定毕业论文主题。

研究方向/兴趣：${input.direction}
学科类型：${input.discipline || '未指定'}
${input.existing_title ? `已有题目草稿：${input.existing_title}` : ''}${historyBlock}

请生成 3-5 个候选论文题目，每个包含：
- 具体的研究角度
- 可行性评估（高/中/低）
- 创新点说明

推荐最佳题目作为 confirmed_title，并给出核心研究问题（research_question）。

要求：
1. 题目具体可操作，避免过于宏观
2. 适合本科生水平
3. 中文题目，符合中国高校毕业论文规范`

    let object: z.infer<typeof TopicOutputSchema>
    try {
      object = await safeGenerateObject({
        model: model as LanguageModel,
        schema: TopicOutputSchema,
        prompt,
        maxOutputTokens: 1400,
        timeoutMs: 12000,
        fallbackToText: false,
      })
    } catch (error) {
      console.warn('Topic agent fallback to heuristic output:', error)
      return buildHeuristicTopic(input)
    }

    const candidates = object.candidates.length > 0
      ? object.candidates
      : [
          {
            title: `${input.direction}研究`,
            angle: '研究角度待补充',
            feasibility: '中',
            innovation: '创新点待补充',
          },
        ]

    const confirmedTitle = object.confirmed_title.trim() || candidates[0].title
    const researchQuestion =
      object.research_question.trim() || `围绕"${confirmedTitle}"的核心研究问题是什么？`

    return {
      candidates: candidates.slice(0, 5),
      confirmed_title: confirmedTitle,
      research_question: researchQuestion,
    }
  }
}

export const topicAgent = new TopicAgent()
