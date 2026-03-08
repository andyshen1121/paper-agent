import { streamText } from 'ai'
import { getProvider } from '@/lib/llm/providers'
import { llmRouter } from '@/lib/llm/router'
import { Reference } from '@/lib/memory/session'

export interface WriteInput {
  section_id: string
  section_title: string
  notes: string
  thesis_title: string
  references: Reference[]
  previous_sections?: string
}

export interface WriteOutput {
  section_id: string
  content: string
}

export class WriteAgent {
  async run(input: WriteInput): Promise<WriteOutput> {
    const modelId = llmRouter.getModelId('write')
    const model = getProvider(modelId)

    const refList = input.references.slice(0, 5)
      .map(r => `[${r.authors[0] ?? ''}等, ${r.year}] ${r.title}`)
      .join('\n')

    const result = streamText({
      model: model as Parameters<typeof streamText>[0]['model'],
      temperature: 1,
      prompt: `请为以下章节撰写正文内容：

论文题目：${input.thesis_title}
章节标题：${input.section_title}
写作要点：${input.notes}
${refList ? `参考文献：\n${refList}` : ''}
${input.previous_sections ? `前文摘要：\n${input.previous_sections}` : ''}

写作要求：
1. 中文学术写作风格，正式规范
2. 字数：500-1500字
3. 逻辑清晰，段落过渡自然
4. 如引用文献请在句末标注[作者, 年份]
5. 直接输出正文，不需要标题`,
    })

    return {
      section_id: input.section_id,
      content: await result.text,
    }
  }

  stream(input: WriteInput) {
    const modelId = llmRouter.getModelId('write')
    const model = getProvider(modelId)

    const refList = input.references.slice(0, 5)
      .map(r => `[${r.authors[0] ?? ''}等, ${r.year}] ${r.title}`)
      .join('\n')

    return streamText({
      model: model as Parameters<typeof streamText>[0]['model'],
      temperature: 1,
      prompt: `请为章节"${input.section_title}"撰写正文。写作要点：${input.notes}${refList ? `\n参考文献：${refList}` : ''}`,
    })
  }
}

export const writeAgent = new WriteAgent()
