import { NextRequest, NextResponse } from 'next/server'
import { SessionManager } from '@/lib/memory/session'
import { llmRouter } from '@/lib/llm/router'
import { createSSEStream } from '@/lib/streaming/sse'
import { buildWritePrompt } from '@/lib/agents/write'

export async function POST(req: NextRequest) {
  try {
    const { sessionId, section_id, section_title, notes } = await req.json()

    if (!sessionId || !section_id) {
      return NextResponse.json({ error: 'sessionId and section_id required' }, { status: 400 })
    }

    const session = new SessionManager(sessionId)
    const context = await session.getContext()

    await session.set('progress', {
      ...context.progress,
      [section_id]: 'generating',
    })

    const prompt = buildWritePrompt({
      section_id,
      section_title,
      notes,
      thesis_title: context.thesis_title,
      references: context.references,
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

        await session.set('progress', {
          ...context.progress,
          [section_id]: 'done',
        })
        return { section_id }
      },
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'write skill failed'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
