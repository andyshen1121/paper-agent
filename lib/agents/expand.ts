import { z } from 'zod'
import { OutlineSection } from './outline'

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

export function buildExpandPrompt(input: ExpandAnalysisInput): string {
  const outlineStr = input.outline_chapters
    .map(c => `${c.id}: ${c.title} (${c.notes})`)
    .join('\n')

  return `以下是用户自己写的英文小论文内容：

${input.paper_text.slice(0, 8000)}

以下是中文毕业论文章节大纲：
${outlineStr}

请：
1. 解析英文小论文的核心内容（研究问题、方法、结论、关键点）
2. 将小论文内容映射到对应大纲章节
3. 标记哪些章节需要新写（gap: true），哪些可从小论文扩展（gap: false）
4. 为gap章节提供写作建议

content_from_paper 填写该章节可从小论文哪部分扩展的描述

请以 JSON 格式输出。`
}

/** Parse the raw LLM text output into a validated ExpandAnalysis */
export function parseExpandResult(text: string): ExpandAnalysis {
  const stripped = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim()
  const fenced = stripped.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)
  const jsonStr = fenced?.[1]?.trim() ?? stripped.match(/\{[\s\S]*\}/)?.[0] ?? stripped

  const parsed = JSON.parse(jsonStr)
  return ExpandAnalysisSchema.parse(parsed) as ExpandAnalysis
}

export const expandAgent = {
  buildPrompt: buildExpandPrompt,
  parseResult: parseExpandResult,
}
