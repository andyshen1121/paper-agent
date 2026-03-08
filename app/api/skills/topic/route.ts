import { NextRequest, NextResponse } from 'next/server'
import { topicAgent, TopicInput } from '@/lib/agents/topic'
import { SessionManager } from '@/lib/memory/session'
import { llmRouter } from '@/lib/llm/router'

function buildErrorChain(error: unknown): string[] {
  if (!(error instanceof Error)) {
    return [String(error)]
  }

  const chain: string[] = []
  let current: unknown = error
  let depth = 0

  while (current instanceof Error && depth < 8) {
    chain.push(`${current.name}: ${current.message}`)
    current = current.cause
    depth += 1
  }

  return chain
}

export async function POST(req: NextRequest) {
  const requestId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`

  try {
    const { sessionId, input } = await req.json()

    if (!sessionId || !input) {
      return NextResponse.json(
        { error: 'sessionId and input required', requestId },
        { status: 400 }
      )
    }

    const normalizedInput: TopicInput =
      typeof input === 'string'
        ? { direction: input }
        : typeof input === 'object' && input !== null
          ? (() => {
              const raw = input as Record<string, unknown>
              const direction =
                ([
                  raw.direction,
                  raw.research_direction,
                  raw.topic,
                  raw.query,
                  raw.message,
                  raw.input,
                ].find(value => typeof value === 'string' && value.trim()) as string | undefined) ?? ''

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
            })()
          : { direction: '' }

    if (!normalizedInput.direction.trim()) {
      return NextResponse.json(
        { error: 'input.direction required', requestId },
        { status: 400 }
      )
    }

    const result = await topicAgent.run(normalizedInput)

    const session = new SessionManager(sessionId)
    await session.set('thesis_title', result.confirmed_title)
    await session.set('research_question', result.research_question)

    return NextResponse.json(result)
  } catch (error) {
    const model = llmRouter.getModelId('topic')
    const fallbackModel = llmRouter.getFallbackModelId('topic')
    const errorChain = buildErrorChain(error)

    console.error(`[topic][${requestId}] route failed`, {
      requestId,
      model,
      fallbackModel,
      errorChain,
      stack: error instanceof Error ? error.stack : undefined,
    })

    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'topic route failed',
        model,
        fallbackModel,
        requestId,
        errorChain,
      },
      { status: 500 }
    )
  }
}
