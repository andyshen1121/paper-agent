import { NextRequest, NextResponse } from 'next/server'
import { SessionManager } from '@/lib/memory/session'
import { llmRouter } from '@/lib/llm/router'
import { createSSEStream } from '@/lib/streaming/sse'
import { buildWritePrompt } from '@/lib/agents/write'

export async function POST(req: NextRequest) {
  try {
    const { sessionId, section_id, section_title, notes, thesis_title, references } = await req.json()

    if (!sessionId || !section_id) {
      return NextResponse.json({ error: 'sessionId and section_id required' }, { status: 400 })
    }

    const session = new SessionManager(sessionId)

    // 从 request body 读取上下文，不再从 Redis Hash 读写
    const prompt = buildWritePrompt({
      section_id,
      section_title,
      notes,
      thesis_title: thesis_title ?? '',
      references: references ?? [],
    })

    return createSSEStream({
      models: [llmRouter.getModelId('write'), llmRouter.getFallbackModelId('write')],
      messages: [{ role: 'user', content: prompt }],
      maxTokens: 3000,
      enableThinking: true,
      timeoutMs: 120000,
      async onComplete(fullText) {
        const assistantText = fullText.trim()
        if (assistantText) {
          await session.addMessage({ role: 'assistant', content: assistantText, timestamp: Date.now() })
        }
        // progress 状态完全由前端管理
        return { section_id }
      },
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'write skill failed'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
