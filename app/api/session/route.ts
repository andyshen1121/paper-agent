import { NextRequest, NextResponse } from 'next/server'
import { SessionManager } from '@/lib/memory/session'

export async function DELETE(req: NextRequest) {
  const { sessionId } = await req.json() as { sessionId?: string }

  if (!sessionId) {
    return NextResponse.json({ error: 'sessionId required' }, { status: 400 })
  }

  const session = new SessionManager(sessionId)
  await session.destroy()

  return NextResponse.json({ ok: true })
}
