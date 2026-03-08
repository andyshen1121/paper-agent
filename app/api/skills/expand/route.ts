import { NextRequest, NextResponse } from 'next/server'
import { expandAgent } from '@/lib/agents/expand'
import { SessionManager } from '@/lib/memory/session'
import { OutlineSection } from '@/lib/agents/outline'

export async function POST(req: NextRequest) {
  const { sessionId, paper_text } = await req.json()

  if (!sessionId || !paper_text) {
    return NextResponse.json({ error: 'sessionId and paper_text required' }, { status: 400 })
  }

  const session = new SessionManager(sessionId)
  const context = await session.getContext()

  const outline = context.outline as { chapters?: OutlineSection[] }
  if (!outline?.chapters?.length) {
    return NextResponse.json(
      { error: 'Outline not found. Run outline agent first.' },
      { status: 400 }
    )
  }

  try {
    const result = await expandAgent.analyze({
      paper_text,
      outline_chapters: outline.chapters,
    })
    return NextResponse.json(result)
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'expand skill failed'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
