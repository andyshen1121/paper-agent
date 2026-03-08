import { NextRequest, NextResponse } from 'next/server'
import { plannerAgent } from '@/lib/agents/planner'
import { SessionManager } from '@/lib/memory/session'
import { llmRouter } from '@/lib/llm/router'

export async function POST(req: NextRequest) {
  try {
    const { message, sessionId } = await req.json()

    if (!message || !sessionId) {
      return NextResponse.json(
        { error: 'message and sessionId required' },
        { status: 400 }
      )
    }

    const session = new SessionManager(sessionId)
    const context = await session.getContext()

    await session.addMessage({ role: 'user', content: message, timestamp: Date.now() })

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
