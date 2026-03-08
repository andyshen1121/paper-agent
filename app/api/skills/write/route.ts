import { NextRequest } from 'next/server'
import { writeAgent } from '@/lib/agents/write'
import { SessionManager } from '@/lib/memory/session'

export async function POST(req: NextRequest) {
  try {
    const { sessionId, section_id, section_title, notes } = await req.json()

    if (!sessionId || !section_id) {
      return new Response('sessionId and section_id required', { status: 400 })
    }

    const session = new SessionManager(sessionId)
    const context = await session.getContext()

    await session.set('progress', {
      ...context.progress,
      [section_id]: 'generating',
    })

    const result = writeAgent.stream({
      section_id,
      section_title,
      notes,
      thesis_title: context.thesis_title,
      references: context.references,
    })

    return result.toUIMessageStreamResponse()
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'write skill failed'
    return new Response(msg, { status: 500 })
  }
}
