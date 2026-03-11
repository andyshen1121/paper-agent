import { z } from 'zod'
import { Reference } from '@/lib/memory/session'

export interface OutlineSection {
  id: string
  title: string
  level: number
  notes: string
  sections: OutlineSection[]
}

export interface OutlineOutput {
  chapters: OutlineSection[]
  discipline: string
}

// 固定两层结构（章→节）用于 zod 校验
const SubSectionSchema = z.object({
  id: z.string(),
  title: z.string(),
  level: z.number(),
  notes: z.string(),
})

const ChapterSchema = z.object({
  id: z.string(),
  title: z.string(),
  level: z.number(),
  notes: z.string(),
  sections: z.array(SubSectionSchema),
})

const OutlineSchema = z.object({
  chapters: z.array(ChapterSchema),
  discipline: z.string(),
})

export function buildOutlinePrompt(input: {
  thesis_title: string
  research_question: string
  references: Reference[]
}): string {
  const refTitles = input.references.slice(0, 10).map(r => r.title).join('\n- ')

  return `请为以下本科毕业论文生成详细章节框架：

论文题目：${input.thesis_title}
研究问题：${input.research_question}
参考文献摘录：${refTitles ? `\n- ${refTitles}` : '暂无'}

要求：
1. 漏斗结构：从宏观背景收束到具体研究问题
2. 标准5章结构：
   - 第一章 绪论（背景→研究现状→问题→意义→论文结构）
   - 第二章 理论基础/文献综述
   - 第三章 研究设计/方法
   - 第四章 结果与分析
   - 第五章 结论与展望
3. 每章2-4个小节
4. 每节提供writing notes（写作提示）
5. 自动识别学科类型（STEM/humanities/social_science/other）

id格式：ch1, ch1-1, ch1-2, ch2 等

请以 JSON 格式输出，格式为：
{"chapters":[{"id":"ch1","title":"...","level":1,"notes":"...","sections":[{"id":"ch1-1","title":"...","level":2,"notes":"..."}]}],"discipline":"STEM"}`
}

/** Parse the raw LLM text output into a validated OutlineOutput */
export function parseOutlineResult(text: string): OutlineOutput {
  // Extract JSON from text (may contain markdown fencing or thinking blocks)
  const stripped = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim()
  const fenced = stripped.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)
  const jsonStr = fenced?.[1]?.trim() ?? stripped.match(/\{[\s\S]*\}/)?.[0] ?? stripped

  const parsed = JSON.parse(jsonStr)
  const validated = OutlineSchema.parse(parsed)

  return {
    discipline: validated.discipline,
    chapters: validated.chapters.map(ch => ({
      ...ch,
      sections: ch.sections.map(s => ({ ...s, sections: [] })),
    })),
  }
}

export const outlineAgent = {
  buildPrompt: buildOutlinePrompt,
  parseResult: parseOutlineResult,
}
