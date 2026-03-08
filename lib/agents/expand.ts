import { z } from 'zod'
import { getProvider } from '@/lib/llm/providers'
import { llmRouter } from '@/lib/llm/router'
import { OutlineSection } from './outline'
import { safeGenerateObject } from '@/lib/llm/generate'
import { LanguageModel } from 'ai'

export interface ExpandAnalysisInput {
  paper_text: string
  outline_chapters: OutlineSection[]
}

export interface ChapterMapping {
  chapter_id: string
  content_from_paper: string
  gap: boolean
  notes?: string
}

export interface ExpandAnalysis {
  parsed: {
    problem: string
    method: string
    conclusion: string
    key_points: string[]
  }
  chapter_mapping: ChapterMapping[]
}

const ExpandAnalysisSchema = z.object({
  parsed: z.object({
    problem: z.string(),
    method: z.string(),
    conclusion: z.string(),
    key_points: z.array(z.string()),
  }),
  chapter_mapping: z.array(z.object({
    chapter_id: z.string(),
    content_from_paper: z.string(),
    gap: z.boolean(),
    notes: z.string().optional(),
  })),
})

export class ExpandAgent {
  async analyze(input: ExpandAnalysisInput): Promise<ExpandAnalysis> {
    const modelId = llmRouter.getModelId('expand')
    const model = getProvider(modelId)

    const outlineStr = input.outline_chapters
      .map(c => `${c.id}: ${c.title} (${c.notes})`)
      .join('\n')

    const prompt = `以下是用户自己写的英文小论文内容：

${input.paper_text.slice(0, 8000)}

以下是中文毕业论文章节大纲：
${outlineStr}

请：
1. 解析英文小论文的核心内容（研究问题、方法、结论、关键点）
2. 将小论文内容映射到对应大纲章节
3. 标记哪些章节需要新写（gap: true），哪些可从小论文扩展（gap: false）
4. 为gap章节提供写作建议

content_from_paper 填写该章节可从小论文哪部分扩展的描述`

    const object = await safeGenerateObject({
      model: model as LanguageModel,
      schema: ExpandAnalysisSchema,
      prompt,
      maxOutputTokens: 2000,
      timeoutMs: 20000,
    })

    return object as ExpandAnalysis
  }
}

export const expandAgent = new ExpandAgent()
