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

export function buildWritePrompt(input: WriteInput): string {
  const refList = input.references.slice(0, 5)
    .map(r => `[${r.authors[0] ?? ''}等, ${r.year}] ${r.title}`)
    .join('\n')

  return `请为以下章节撰写正文内容：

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
5. 直接输出正文，不需要标题`
}

export const writeAgent = {
  buildPrompt: buildWritePrompt,
}
