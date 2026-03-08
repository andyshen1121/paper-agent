import { NextRequest, NextResponse } from 'next/server'
import { topicAgent } from '@/lib/agents/topic'
import { SessionManager } from '@/lib/memory/session'

export async function POST(req: NextRequest) {
  const { sessionId, input } = await req.json()

  if (!sessionId || !input) {
    return NextResponse.json({ error: 'sessionId and input required' }, { status: 400 })
  }

  const result = await topicAgent.run(input)

  const session = new SessionManager(sessionId)
  await session.set('thesis_title', result.confirmed_title)
  await session.set('research_question', result.research_question)

  return NextResponse.json(result)
}
