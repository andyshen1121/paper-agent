import { z } from 'zod'
import { getProvider } from '@/lib/llm/providers'
import { llmRouter } from '@/lib/llm/router'
import { Reference } from '@/lib/memory/session'
import { safeGenerateObject } from '@/lib/llm/generate'
import { LanguageModel } from 'ai'

export interface ReferenceInput {
  thesis_title: string
  research_question: string
  uploaded_refs?: Reference[]
}

export interface ReferenceOutput {
  references: Reference[]
  chinese_directions: string[]
  bibtex_suggestions: string[]
}

const LLMRefSchema = z.object({
  chinese_directions: z.array(z.string()),
  bibtex_suggestions: z.array(z.string()),
})

async function searchSemanticScholar(query: string): Promise<Reference[]> {
  const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&fields=title,authors,year,externalIds,venue&limit=10`
  const headers: Record<string, string> = {}
  if (process.env.SEMANTIC_SCHOLAR_API_KEY) {
    headers['x-api-key'] = process.env.SEMANTIC_SCHOLAR_API_KEY
  }

  try {
    const res = await fetch(url, { headers })
    if (!res.ok) return []
    const data = await res.json()
    return (data.data ?? []).map((p: Record<string, unknown>) => {
      const authors = (p.authors as Array<{ name: string }> ?? []).map(a => a.name)
      const year = (p.year as number) ?? 0
      const title = (p.title as string) ?? ''
      const source = (p.venue as string) ?? 'Unknown'
      return {
        id: p.paperId as string,
        title,
        authors,
        year,
        source,
        gb7714: `${authors[0] ?? 'Unknown'}. ${title}[J]. ${source}, ${year}.`,
      }
    })
  } catch {
    return []
  }
}

export class ReferenceAgent {
  async run(input: ReferenceInput): Promise<ReferenceOutput> {
    const modelId = llmRouter.getModelId('reference')
    const model = getProvider(modelId)

    const [apiRefs, llmResult] = await Promise.allSettled([
      searchSemanticScholar(input.thesis_title),
      safeGenerateObject({
        model: model as LanguageModel,
        schema: LLMRefSchema,
        maxOutputTokens: 1200,
        timeoutMs: 15000,
        prompt: `论文题目：${input.thesis_title}
研究问题：${input.research_question}

请推荐：
1. 5-8个中文参考文献搜索方向（用于在知网/万方手动搜索）
2. 如知道高质量参考文献，提供BibTeX格式`,
      }),
    ])

    const references: Reference[] = [
      ...(apiRefs.status === 'fulfilled' ? apiRefs.value : []),
      ...(input.uploaded_refs ?? []),
    ]

    const llmData =
      llmResult.status === 'fulfilled'
        ? llmResult.value
        : { chinese_directions: [], bibtex_suggestions: [] }

    return {
      references,
      chinese_directions: (llmData as { chinese_directions: string[] }).chinese_directions,
      bibtex_suggestions: (llmData as { bibtex_suggestions: string[] }).bibtex_suggestions,
    }
  }
}

export const referenceAgent = new ReferenceAgent()
