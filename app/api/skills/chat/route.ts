import { NextRequest, NextResponse } from 'next/server'
import { SessionManager, ThesisContext } from '@/lib/memory/session'
import { llmRouter } from '@/lib/llm/router'
import { createSSEStream } from '@/lib/streaming/sse'
import { buildChatSystemPrompt } from '@/lib/agents/chat'

export async function POST(req: NextRequest) {
  const { sessionId, input, instruction, context: clientContext } = await req.json()

  if (!sessionId) {
    return NextResponse.json({ error: 'sessionId required' }, { status: 400 })
  }

  const userMessage = (typeof input === 'string' ? input : input?.message ?? input?.query ?? '') as string
  if (!userMessage.trim()) {
    return NextResponse.json({ error: 'input message required' }, { status: 400 })
  }

  const session = new SessionManager(sessionId)
  // 先兜底写入用户消息（planner 路由冷启动时可能写入失败，session.addMessage 有去重保护）
  await session.addMessage({ role: 'user', content: userMessage, timestamp: Date.now() })
  const messages = await session.getMessages()

  // 从 request body 组装上下文
  const context: ThesisContext = {
    thesis_title: clientContext?.thesis_title ?? '',
    research_question: clientContext?.research_question ?? '',
    outline: clientContext?.outline ?? {},
    references: clientContext?.references ?? [],
    progress: clientContext?.progress ?? {},
    messages,
  }

  // instruction 由 planner 注入（前置条件引导等场景），不保存到历史，仅影响本轮系统提示
  const systemPrompt = buildChatSystemPrompt(context, typeof instruction === 'string' ? instruction : undefined)

  // 将完整历史（含当前 user 消息）以标准 messages 数组格式传入模型
  const chatMessages: Array<{ role: string; content: string }> = [
    { role: 'system', content: systemPrompt },
    ...context.messages.map(m => ({ role: m.role, content: m.content })),
  ]

  return createSSEStream({
    models: [llmRouter.getModelId('chat'), llmRouter.getFallbackModelId('chat')],
    messages: chatMessages,
    maxTokens: 2000,
    enableThinking: true,
    timeoutMs: 120000,
    async onComplete(fullText) {
      const assistantText = fullText.trim()
      if (assistantText.length > 0) {
        await session.addMessage({ role: 'assistant', content: assistantText, timestamp: Date.now() })
      }
      return {}
    },
  })
}
