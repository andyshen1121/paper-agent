import { z } from 'zod'
import { getProvider } from '@/lib/llm/providers'
import { llmRouter } from '@/lib/llm/router'
import { Reference } from '@/lib/memory/session'
import { safeGenerateObject } from '@/lib/llm/generate'
import { LanguageModel } from 'ai'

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

const SectionSchema: z.ZodType<OutlineSection> = z.lazy(() =>
  z.object({
    id: z.string(),
    title: z.string(),
    level: z.number(),
    notes: z.string(),
    sections: z.array(SectionSchema),
  })
)

const OutlineSchema = z.object({
  chapters: z.array(SectionSchema),
  discipline: z.string(),
})

export class OutlineAgent {
  async run(input: {
    thesis_title: string
    research_question: string
    references: Reference[]
  }): Promise<OutlineOutput> {
    const modelId = llmRouter.getModelId('outline')
    const model = getProvider(modelId)

    const refTitles = input.references.slice(0, 10).map(r => r.title).join('\n- ')

    const prompt = `请为以下本科毕业论文生成详细章节框架：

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

id格式：ch1, ch1-1, ch1-2, ch2 等`

    const object = await safeGenerateObject({
      model: model as LanguageModel,
      schema: OutlineSchema,
      prompt,
      maxOutputTokens: 2200,
      timeoutMs: 20000,
    })

    return object as OutlineOutput
  }
}

export const outlineAgent = new OutlineAgent()
