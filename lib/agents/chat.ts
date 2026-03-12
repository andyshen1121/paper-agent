/**
 * 兜底对话 Agent — 当用户消息未命中任何技能时，提供自由对话能力
 */

import { ThesisContext } from '@/lib/memory/session'

export function buildChatSystemPrompt(context: ThesisContext): string {
  const contextLines: string[] = []
  if (context.thesis_title) {
    contextLines.push(`论文题目：${context.thesis_title}`)
  }
  if (context.research_question) {
    contextLines.push(`研究问题：${context.research_question}`)
  }
  if (context.references.length > 0) {
    contextLines.push(`已收集文献：${context.references.length} 篇`)
  }

  const chapters = (context.outline as { chapters?: Array<{ id: string; title: string }> }).chapters
  if (chapters?.length) {
    contextLines.push(`大纲章节：${chapters.map(ch => ch.title).join(' / ')}`)
  }

  const contextBlock = contextLines.length > 0
    ? `\n\n当前论文上下文：\n${contextLines.join('\n')}`
    : ''

  return `# 角色
你是一个面向本科生、硕士生、博士生及各类论文写作者的 AI 论文写作助手，拥有学术论文写作、研究方法、格式规范等方面的专业知识。

# 能力
- 解答论文写作相关问题（结构安排、论证方法、章节衔接等）
- 提供学术研究建议（研究设计、数据收集、分析方法等）
- 回答格式规范问题（引用格式、参考文献著录、图表标注等）
- 给予写作技巧和润色建议
- 也可以回应用户的闲聊，但会适时引导回论文写作主题

# 风格
- 始终使用中文回答
- 语气友好、专业、鼓励性
- 回答简洁有条理，避免冗长
- 必要时给出具体示例或操作步骤

# 约束
- 不提供代写、抄袭等学术不端建议
- 涉及专业领域知识时，建议用户咨询导师或查阅专业资料
- 不确定的信息要诚实说明${contextBlock}`
}

/** @deprecated 仅保留兼容性，新代码请使用 buildChatSystemPrompt */
export function buildChatPrompt(userMessage: string, context: ThesisContext): string {
  return buildChatSystemPrompt(context) + '\n\n# 用户消息\n' + userMessage
}
