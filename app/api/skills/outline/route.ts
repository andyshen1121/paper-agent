import { NextRequest, NextResponse } from 'next/server'
import { outlineAgent } from '@/lib/agents/outline'
import { SessionManager } from '@/lib/memory/session'

export async function POST(req: NextRequest) {
  try {
    const { sessionId } = await req.json()

    if (!sessionId) {
      return NextResponse.json({ error: 'sessionId required' }, { status: 400 })
    }

    const session = new SessionManager(sessionId)
    const context = await session.getContext()

    const result = await outlineAgent.run({
      thesis_title: context.thesis_title,
      research_question: context.research_question,
      references: context.references,
    })

    await session.set('outline_json', result)

    return NextResponse.json(result)
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'outline skill failed'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
