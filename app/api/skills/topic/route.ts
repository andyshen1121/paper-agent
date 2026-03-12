import { NextRequest, NextResponse } from 'next/server'
import { buildTopicStreamPrompt, extractTopicFromText, TopicInput } from '@/lib/agents/topic'
import { SessionManager } from '@/lib/memory/session'
import { buildConversationHistory } from '@/lib/agents/history'
import { llmRouter } from '@/lib/llm/router'
import { createSSEStream } from '@/lib/streaming/sse'

function normalizeInput(input: unknown): TopicInput {
  if (typeof input === 'string') return { direction: input }
  if (typeof input === 'object' && input !== null) {
    const raw = input as Record<string, unknown>
    const direction =
      ([raw.direction, raw.research_direction, raw.topic, raw.query, raw.message, raw.input].find(
        value => typeof value === 'string' && (value as string).trim(),
      ) as string | undefined) ?? ''
    return {
      direction,
      major: typeof raw.major === 'string' ? raw.major : undefined,
      discipline:
        raw.discipline === 'STEM' ||
        raw.discipline === 'humanities' ||
        raw.discipline === 'social_science' ||
        raw.discipline === 'other'
          ? raw.discipline
          : undefined,
      existing_title: typeof raw.existing_title === 'string' ? raw.existing_title : undefined,
    }
  }
  return { direction: '' }
}

export async function POST(req: NextRequest) {
  let sessionId: string
  let topicInput: TopicInput

  let userMessage: string | undefined
  try {
    const body = await req.json()
    if (!body.sessionId || !body.input) {
      return NextResponse.json({ error: 'sessionId and input required' }, { status: 400 })
    }
    sessionId = body.sessionId
    userMessage = typeof body.userMessage === 'string' ? body.userMessage : undefined
    topicInput = normalizeInput(body.input)
    if (!topicInput.direction.trim()) {
      return NextResponse.json({ error: 'input.direction required' }, { status: 400 })
    }
  } catch {
    return NextResponse.json({ error: 'invalid request body' }, { status: 400 })
  }

  const session = new SessionManager(sessionId)
  const context = await session.getContext()
  const topicInputWithHistory: TopicInput = {
    ...topicInput,
    conversation_history: buildConversationHistory(context.messages),
  }
  const prompt = buildTopicStreamPrompt(topicInputWithHistory)

  return createSSEStream({
    models: [llmRouter.getModelId('topic'), llmRouter.getFallbackModelId('topic')],
    messages: [{ role: 'user', content: prompt }],
    maxTokens: 2000,
    enableThinking: true,
    timeoutMs: 120000,
    async onComplete(fullText) {
      const { confirmed_title, research_question } = extractTopicFromText(fullText)
      const assistantText = fullText.trim()

      // 先写用户消息（兜底：planner 路由在冷启动时可能写入失败）
      if (userMessage) {
        await session.addMessage({ role: 'user', content: userMessage, timestamp: Date.now() })
      }
      if (assistantText) {
        await session.addMessage({ role: 'assistant', content: assistantText, timestamp: Date.now() })
      }

      if (confirmed_title || research_question) {
        await Promise.allSettled([
          confirmed_title ? session.set('thesis_title', confirmed_title) : Promise.resolve(),
          research_question ? session.set('research_question', research_question) : Promise.resolve(),
        ])
      }

      return { confirmed_title, research_question }
    },
  })
}
