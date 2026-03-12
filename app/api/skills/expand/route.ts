import { NextRequest, NextResponse } from 'next/server'
import { SessionManager } from '@/lib/memory/session'
import { OutlineSection } from '@/lib/agents/outline'
import { llmRouter } from '@/lib/llm/router'
import { createSSEStream } from '@/lib/streaming/sse'
import { buildExpandPrompt, parseExpandResult } from '@/lib/agents/expand'

export async function POST(req: NextRequest) {
  const { sessionId, paper_text, userMessage, outline } = await req.json()

  if (!sessionId || !paper_text) {
    return NextResponse.json({ error: 'sessionId and paper_text required' }, { status: 400 })
  }

  // 从 request body 读取 outline，不再从 Redis Hash
  const outlineData = outline as { chapters?: OutlineSection[] } | undefined
  if (!outlineData?.chapters?.length) {
    return NextResponse.json(
      { error: 'Outline not found. Run outline agent first.' },
      { status: 400 }
    )
  }

  const session = new SessionManager(sessionId)

  const prompt = buildExpandPrompt({ paper_text, outline_chapters: outlineData.chapters })

  return createSSEStream({
    models: [llmRouter.getModelId('expand'), llmRouter.getFallbackModelId('expand')],
    messages: [{ role: 'user', content: prompt }],
    maxTokens: 3000,
    enableThinking: true,
    timeoutMs: 120000,
    async onComplete(fullText) {
      const assistantText = fullText.trim()
      if (userMessage) {
        await session.addMessage({ role: 'user', content: userMessage, timestamp: Date.now() })
      }
      if (assistantText) {
        await session.addMessage({ role: 'assistant', content: assistantText, timestamp: Date.now() })
      }

      try {
        const result = parseExpandResult(fullText)
        return { result }
      } catch (err) {
        console.error('[expand] parse failed:', err instanceof Error ? err.message : err)
        return { parseError: '扩写解析失败，请重试' }
      }
    },
  })
}
