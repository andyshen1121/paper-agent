import { NextRequest, NextResponse } from 'next/server'
import { SessionManager } from '@/lib/memory/session'
import { llmRouter } from '@/lib/llm/router'
import { createSSEStream } from '@/lib/streaming/sse'
import { buildOutlinePrompt, parseOutlineResult } from '@/lib/agents/outline'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { sessionId, userMessage } = body

    if (!sessionId) {
      return NextResponse.json({ error: 'sessionId required' }, { status: 400 })
    }

    const session = new SessionManager(sessionId)

    // 从 request body 读取上下文，不再从 Redis Hash
    const thesisTitle = body.thesis_title ?? ''
    const researchQuestion = body.research_question ?? ''
    const references = body.references ?? []

    const prompt = buildOutlinePrompt({ thesis_title: thesisTitle, research_question: researchQuestion, references })

    return createSSEStream({
      models: [llmRouter.getModelId('outline'), llmRouter.getFallbackModelId('outline')],
      messages: [{ role: 'user', content: prompt }],
      maxTokens: 4000,
      enableThinking: true,
      timeoutMs: 120000,
      async onComplete(fullText) {
        const assistantText = fullText.trim()
        if (userMessage) {
          await session.addMessage({ role: 'user', content: userMessage as string, timestamp: Date.now() })
        }
        if (assistantText) {
          await session.addMessage({ role: 'assistant', content: assistantText, timestamp: Date.now() })
        }

        try {
          const result = parseOutlineResult(fullText)
          // 不再写入 Redis Hash，通过 SSE done event 返回
          return { outline: result }
        } catch (err) {
          console.error('[outline] parse failed:', err instanceof Error ? err.message : err)
          return { parseError: '大纲 JSON 解析失败，请重试' }
        }
      },
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'outline skill failed'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
