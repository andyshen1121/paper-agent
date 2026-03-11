import { NextRequest, NextResponse } from 'next/server'
import { SessionManager } from '@/lib/memory/session'
import { llmRouter } from '@/lib/llm/router'
import { createSSEStream } from '@/lib/streaming/sse'
import { buildChatPrompt } from '@/lib/agents/chat'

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
  const context = await session.getContext()

  // 存储用户消息
  await session.addMessage({ role: 'user', content: userMessage, timestamp: Date.now() })

  const prompt = buildChatPrompt(userMessage, context)

  return createSSEStream({
    models: [llmRouter.getModelId('chat'), llmRouter.getFallbackModelId('chat')],
    messages: [{ role: 'user', content: prompt }],
    maxTokens: 2000,
    enableThinking: true,
    timeoutMs: 120000,
    async onComplete(fullText) {
      const assistantText = fullText.trim()
      if (assistantText.length > 0) {
        // 存储助手回复
        await session.addMessage({ role: 'assistant', content: assistantText, timestamp: Date.now() })
      }
      return {}
    },
  })
}
