import { NextRequest, NextResponse } from 'next/server'
import { referenceAgent } from '@/lib/agents/reference'
import { SessionManager } from '@/lib/memory/session'

export async function POST(req: NextRequest) {
  const { sessionId, input } = await req.json()

  if (!sessionId) {
    return NextResponse.json({ error: 'sessionId required' }, { status: 400 })
  }

  const session = new SessionManager(sessionId)
  const context = await session.getContext()

  try {
    const result = await referenceAgent.run({
      thesis_title: context.thesis_title,
      research_question: context.research_question,
      uploaded_refs: Array.isArray(input?.uploaded_refs) ? input.uploaded_refs : undefined,
    })

    await session.set('references', result.references)

    return NextResponse.json(result)
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'reference skill failed'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
