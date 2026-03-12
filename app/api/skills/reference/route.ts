import { NextRequest, NextResponse } from 'next/server'
import { SessionManager } from '@/lib/memory/session'
import { llmRouter } from '@/lib/llm/router'
import { createSSEStream } from '@/lib/streaming/sse'
import { searchSemanticScholar, searchOpenAlex, buildReferencePrompt, parseReferenceResult } from '@/lib/agents/reference'
import { Reference } from '@/lib/memory/session'

export async function POST(req: NextRequest) {
  const { sessionId, input, userMessage, thesis_title, research_question } = await req.json()

  if (!sessionId) {
    return NextResponse.json({ error: 'sessionId required' }, { status: 400 })
  }

  const session = new SessionManager(sessionId)

  const userQuery = (input?.query as string) ?? ''
  // 从 request body 读取上下文，不再从 Redis Hash
  const thesisTitle = thesis_title || userQuery
  const researchQuestion = research_question || userQuery
  const uploadedRefs: Reference[] = Array.isArray(input?.uploaded_refs) ? input.uploaded_refs : []

  const prompt = buildReferencePrompt({ thesis_title: thesisTitle, research_question: researchQuestion })

  return createSSEStream({
    models: [llmRouter.getModelId('reference'), llmRouter.getFallbackModelId('reference')],
    messages: [{ role: 'user', content: prompt }],
    maxTokens: 4000,
    enableThinking: true,
    timeoutMs: 120000,
    async onComplete(fullText) {
      const assistantText = fullText.trim()
      if (userMessage) {
        await session.addMessage({ role: 'user', content: userMessage, timestamp: Date.now() })
      }
      if (assistantText) {
        await session.addMessage({ role: 'assistant', content: assistantText, timestamp: Date.now() })
      }

      // Parse LLM output to get english keywords
      const prelimResult = parseReferenceResult(fullText, []) as { _englishKeywords?: string[] }
      const keywords = prelimResult._englishKeywords ?? []
      const query = keywords.length > 0
        ? keywords.slice(0, 3).join(' ')
        : (thesisTitle || userQuery || 'academic research')

      // Search OpenAlex + Semantic Scholar in parallel (both free, real links)
      const [oalexRefs, ssRefs] = await Promise.all([
        searchOpenAlex(query, 15).catch(() => [] as Reference[]),
        searchSemanticScholar(query).catch(() => [] as Reference[]),
      ])

      const apiRefs = deduplicateRefs([...oalexRefs, ...ssRefs])
      const result = parseReferenceResult(fullText, [...apiRefs, ...uploadedRefs])
      // 不再写入 Redis Hash，通过 SSE done event 返回
      return { result }
    },
  })
}

/** Deduplicate references by normalized title */
function deduplicateRefs(refs: Reference[]): Reference[] {
  const seen = new Set<string>()
  return refs.filter(ref => {
    const key = ref.title.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
