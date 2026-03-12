import { NextRequest, NextResponse } from 'next/server'
import { plannerAgent } from '@/lib/agents/planner'
import { SessionManager, ThesisContext } from '@/lib/memory/session'
import { llmRouter } from '@/lib/llm/router'

export async function POST(req: NextRequest) {
  try {
    const { message, sessionId, context: clientContext } = await req.json()

    if (!message || !sessionId) {
      return NextResponse.json(
        { error: 'message and sessionId required' },
        { status: 400 }
      )
    }

    const session = new SessionManager(sessionId)
    const messages = await session.getMessages()

    await session.addMessage({ role: 'user', content: message, timestamp: Date.now() })

    // 从前端传入的 context 组装 ThesisContext
    const context: ThesisContext = {
      thesis_title: clientContext?.thesis_title ?? '',
      research_question: clientContext?.research_question ?? '',
      outline: clientContext?.outline ?? {},
      references: clientContext?.references ?? [],
      progress: clientContext?.progress ?? {},
      messages,
    }

    const plan = await plannerAgent.plan(message, context)

    return NextResponse.json({
      ...plan,
      plannerModel: llmRouter.getModelId('planner'),
      fallbackModel: llmRouter.getFallbackModelId('planner'),
    })
  } catch (error) {
    console.error('Planner route failed:', error)
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'planner route failed',
        plannerModel: llmRouter.getModelId('planner'),
        fallbackModel: llmRouter.getFallbackModelId('planner'),
      },
      { status: 500 }
    )
  }
}
