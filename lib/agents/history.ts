/**
 * 历史对话格式化工具
 */

import { Message } from '@/lib/memory/session'

/**
 * 将会话消息格式化为可读的对话历史
 */
export function buildConversationHistory(messages: Message[]): string {
  if (messages.length === 0) {
    return ''
  }

  return messages
    .map((message, index) => {
      const role = message.role === 'user' ? '用户' : '助手'
      const compact = message.content.replace(/\s+/g, ' ').trim()
      return `${index + 1}. ${role}：${compact}`
    })
    .join('\n')
}
