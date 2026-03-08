import { NextRequest, NextResponse } from 'next/server'
import { plannerAgent } from '@/lib/agents/planner'
import { SessionManager } from '@/lib/memory/session'

export async function POST(req: NextRequest) {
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

  return NextResponse.json(plan)
}
