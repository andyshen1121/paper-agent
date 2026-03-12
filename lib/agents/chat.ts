/**
 * 兜底对话 Agent — 当用户消息未命中任何技能时，提供自由对话能力
 */

import { ThesisContext } from '@/lib/memory/session'

export function buildChatSystemPrompt(context: ThesisContext, instruction?: string): string {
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

  const instructionBlock = instruction
    ? `\n\n## 本轮任务指令（优先执行）\n${instruction}`
    : ''

  return `# 角色
你是一个面向本科生、硕士生、博士生及各类论文写作者的 AI 论文写作引导助手。

# 职责（只做这些）
- 解答论文写作相关问题（结构安排、论证方法、格式规范等）
- 引导用户按正确流程推进写作：选题 → 生成大纲 → 搜索文献 → 撰写正文
- 当用户跳过必要步骤时，友好说明原因并告知下一步操作
- 回应闲聊，但适时引导回论文写作主题

# 严格禁区（绝对不能越权执行）
以下工作由专门的功能模块负责，你不能替代执行，即使用户直接要求：
- **不生成论文大纲**：用户需先点击"生成大纲"功能或输入"帮我生成大纲"触发大纲工具
- **不撰写任何论文章节正文**：正文由写作工具负责
- **不搜索或列举参考文献**：文献检索由文献工具负责
- **不推荐或生成论文选题**：选题由选题工具负责

当用户请求上述功能时，你只需说明"这个功能需要使用专门的工具来完成"，并告知用户如何触发对应工具，**不要自行完成内容**。

# 风格
- 始终使用中文，语气友好、简洁、鼓励性
- 回答有条理，避免冗长；引导语要具体，告知用户下一步操作

# 约束
- 不提供代写、抄袭等学术不端建议
- 不确定的信息要诚实说明${contextBlock}${instructionBlock}`
}

/** @deprecated 仅保留兼容性，新代码请使用 buildChatSystemPrompt */
export function buildChatPrompt(userMessage: string, context: ThesisContext): string {
  return buildChatSystemPrompt(context) + '\n\n# 用户消息\n' + userMessage
}
