import { NextRequest, NextResponse } from 'next/server'
import { SessionManager } from '@/lib/memory/session'
import { llmRouter } from '@/lib/llm/router'
import { createSSEStream } from '@/lib/streaming/sse'
import { buildChatSystemPrompt } from '@/lib/agents/chat'

export async function POST(req: NextRequest) {
  const { sessionId, input } = await req.json()

  if (!sessionId) {
    return NextResponse.json({ error: 'sessionId required' }, { status: 400 })
  }

  const userMessage = (typeof input === 'string' ? input : input?.message ?? input?.query ?? '') as string
  if (!userMessage.trim()) {
    return NextResponse.json({ error: 'input message required' }, { status: 400 })
  }

  const session = new SessionManager(sessionId)
  // context.messages 已由 planner route 写入当前 user 消息，此处直接读取即可
  const context = await session.getContext()

  const systemPrompt = buildChatSystemPrompt(context)

  // 将完整历史（含当前 user 消息）以标准 messages 数组格式传入模型
  const messages: Array<{ role: string; content: string }> = [
    { role: 'system', content: systemPrompt },
    ...context.messages.map(m => ({ role: m.role, content: m.content })),
  ]

  return createSSEStream({
    models: [llmRouter.getModelId('chat'), llmRouter.getFallbackModelId('chat')],
    messages,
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
