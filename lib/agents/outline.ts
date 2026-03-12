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

  return `请为以下本科毕业论文生成详细章节框架。

论文题目：${input.thesis_title}
研究问题：${input.research_question}
参考文献摘录：${refTitles ? `\n- ${refTitles}` : '暂无'}

## 核心要求（必须严格遵守）

**章节标题必须紧扣论文题目和研究问题，不得使用"理论基础""研究设计""结果与分析"等通用标题。**

每一章、每一节的标题都必须体现论文的具体研究对象和研究内容。

示例对比：
- 论文题目《基于深度学习的医学影像肿瘤识别研究》
  - 错误（通用）：第二章 理论基础，第三章 研究方法
  - 正确（定制）：第二章 深度学习与医学影像分析综述，第三章 基于CNN的肿瘤特征提取方法

- 论文题目《社交媒体对大学生消费行为的影响研究》
  - 错误（通用）：第三章 研究设计，第四章 数据分析
  - 正确（定制）：第三章 大学生社交媒体使用与消费决策调查设计，第四章 社交媒体影响消费行为的实证分析

## 结构要求

1. 漏斗结构：从宏观背景逐步收束到具体研究问题
2. 五章框架（章标题必须与论文题目强相关）：
   - 第一章：绪论类（研究背景、现状、问题、意义、结构）
   - 第二章：文献综述/理论框架类（聚焦本论文的具体领域）
   - 第三章：研究方法/设计类（针对本论文的具体研究对象）
   - 第四章：核心研究内容/结果与分析（论文最重要章节，标题最能体现研究贡献）
   - 第五章：结论与展望类
3. 每章2-4个小节，节标题同样必须具体
4. 每节提供 writing notes（写作提示，说明该节应包含哪些具体内容）
5. 自动识别学科类型（STEM/humanities/social_science/other）

id格式：ch1, ch1-1, ch1-2, ch2 等

请以 JSON 格式输出：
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
