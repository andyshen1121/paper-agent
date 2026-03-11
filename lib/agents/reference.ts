import { z } from 'zod'
import { Reference } from '@/lib/memory/session'

export interface ReferenceInput {
  thesis_title: string
  research_question: string
  uploaded_refs?: Reference[]
}

export interface ReferenceOutput {
  references: Reference[]
  chinese_directions: string[]
}

const LLMRefSchema = z.object({
  english_keywords: z.array(z.string()).optional(),
  recommended_references: z.array(z.object({
    title: z.string(),
    authors: z.string(),
    year: z.number().or(z.string()),
    source: z.string(),
  })).optional(),
  chinese_directions: z.array(z.string()),
})

/**
 * Search Semantic Scholar with English keywords.
 * Extracts DOI → url from externalIds.
 */
export async function searchSemanticScholar(query: string): Promise<Reference[]> {
  const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&fields=title,authors,year,externalIds,venue,url&limit=10`
  const headers: Record<string, string> = {}
  if (process.env.SEMANTIC_SCHOLAR_API_KEY) {
    headers['x-api-key'] = process.env.SEMANTIC_SCHOLAR_API_KEY
  }

  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(10000) })
    if (!res.ok) return []
    const data = await res.json()
    return (data.data ?? []).map((p: Record<string, unknown>) => {
      const authors = (p.authors as Array<{ name: string }> ?? []).map(a => a.name)
      const year = (p.year as number) ?? 0
      const title = (p.title as string) ?? ''
      const source = (p.venue as string) ?? ''
      const externalIds = (p.externalIds as Record<string, string>) ?? {}
      const doi = externalIds.DOI ?? ''
      const paperUrl = doi
        ? `https://doi.org/${doi}`
        : (p.url as string) ?? ''
      return {
        id: `ss-${p.paperId as string}`,
        title,
        authors,
        year,
        source,
        doi,
        url: paperUrl,
        gb7714: `${authors[0] ?? 'Unknown'}. ${title}[J]. ${source || 'Unknown'}, ${year}.`,
      }
    })
  } catch {
    return []
  }
}

/**
 * OpenAlex Work entry (partial, for type safety)
 */
interface OpenAlexWork {
  id: string
  doi: string | null
  title: string
  publication_year: number | null
  authorships: Array<{
    author: { display_name: string }
  }>
  primary_location: {
    source: { display_name: string } | null
    landing_page_url: string | null
  } | null
  open_access: {
    oa_url: string | null
  } | null
}

/**
 * Search OpenAlex — free API with 240M+ works (including Chinese papers).
 * Returns papers with real DOI links and open access URLs.
 * Docs: https://docs.openalex.org/api-entities/works/search-works
 */
export async function searchOpenAlex(query: string, perPage = 10): Promise<Reference[]> {
  const mailto = process.env.OPENALEX_MAILTO || 'paper-agent@example.com'
  const params = new URLSearchParams({
    search: query,
    per_page: String(perPage),
    select: 'id,doi,title,publication_year,authorships,primary_location,open_access',
    mailto,
  })
  const apiKey = process.env.OPENALEX_API_KEY
  if (apiKey) {
    params.set('api_key', apiKey)
  }

  const url = `https://api.openalex.org/works?${params}`

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
    if (!res.ok) return []
    const data = await res.json() as { results?: OpenAlexWork[] }

    return (data.results ?? []).map((w) => {
      const authors = (w.authorships ?? []).map(a => a.author?.display_name).filter(Boolean)
      const year = w.publication_year ?? 0
      // OpenAlex titles may contain HTML tags like <i>, <sub>, <sup> — strip them
      const title = (w.title ?? '').replace(/<[^>]+>/g, '')
      const source = w.primary_location?.source?.display_name ?? ''
      const rawDoi = w.doi ?? ''
      // OpenAlex returns doi as "https://doi.org/10.xxx" — extract the DOI part
      const doi = rawDoi.replace('https://doi.org/', '')
      // Prefer: open access URL > DOI link > landing page
      const paperUrl = w.open_access?.oa_url
        || (doi ? `https://doi.org/${doi}` : '')
        || w.primary_location?.landing_page_url
        || ''

      return {
        id: `oalex-${w.id.replace('https://openalex.org/', '')}`,
        title,
        authors,
        year,
        source,
        doi,
        url: paperUrl,
        gb7714: `${authors[0] ?? 'Unknown'}. ${title}[J]. ${source || 'Unknown'}, ${year}.`,
      }
    }).filter(r => r.title)
  } catch {
    return []
  }
}

/** Build prompt for LLM to recommend references */
export function buildReferencePrompt(input: { thesis_title: string; research_question: string }): string {
  return `你是一个学术文献检索助手。请根据以下论文信息推荐参考文献。

论文题目：${input.thesis_title}
研究问题：${input.research_question}

请完成以下任务：

1. **提取英文检索关键词**：将中文题目转化为3-5个英文学术关键词（用于 Semantic Scholar 检索）

2. **推荐核心参考文献**（8-15篇）：
   - 包含中英文文献，优先推荐高引用、高影响力的论文
   - 每篇必须提供：标题、作者、年份、期刊/会议名
   - **注意：不要编造 DOI 或 URL，只提供你确信存在的文献元信息**

3. **中文检索建议**：5个具体的中文文献检索方向（用于知网/万方手动搜索）

请以 JSON 格式输出：
{
  "english_keywords": ["keyword1", "keyword2"],
  "recommended_references": [
    {
      "title": "论文标题",
      "authors": "作者1, 作者2",
      "year": 2024,
      "source": "期刊/会议名"
    }
  ],
  "chinese_directions": ["检索方向1", "检索方向2"]
}`
}

/** Parse the raw LLM text output into reference result */
export function parseReferenceResult(text: string, apiRefs: Reference[]): ReferenceOutput {
  const stripped = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim()
  const fenced = stripped.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)
  const jsonStr = fenced?.[1]?.trim() ?? stripped.match(/\{[\s\S]*\}/)?.[0] ?? stripped

  let llmRefs: Reference[] = []
  let chineseDirections: string[] = []
  let englishKeywords: string[] = []

  try {
    const parsed = JSON.parse(jsonStr)
    const llmData = LLMRefSchema.parse(parsed)
    chineseDirections = llmData.chinese_directions
    englishKeywords = llmData.english_keywords ?? []

    if (llmData.recommended_references) {
      // LLM 推荐的文献不带 DOI/URL — LLM 生成的 DOI 几乎全是幻觉
      llmRefs = llmData.recommended_references.map((ref, idx) => ({
        id: `llm-ref-${idx}`,
        title: ref.title,
        authors: ref.authors.split(/[,，、;；]/).map(a => a.trim()).filter(Boolean),
        year: typeof ref.year === 'string' ? parseInt(ref.year, 10) || 0 : ref.year,
        source: ref.source,
        gb7714: `${ref.authors.split(/[,，]/)[0]?.trim() ?? 'Unknown'}. ${ref.title}[J]. ${ref.source}, ${ref.year}.`,
      }))
    }
  } catch {
    // LLM output parse failed, continue with API results only
  }

  // Merge: API results first (verified), then LLM recommendations (may be hallucinated)
  // Deduplicate by title similarity
  const allRefs = [...apiRefs]
  const existingTitles = new Set(apiRefs.map(r => r.title.toLowerCase()))
  for (const ref of llmRefs) {
    if (!existingTitles.has(ref.title.toLowerCase())) {
      allRefs.push(ref)
      existingTitles.add(ref.title.toLowerCase())
    }
  }

  return {
    references: allRefs,
    chinese_directions: chineseDirections,
    _englishKeywords: englishKeywords,
  } as ReferenceOutput & { _englishKeywords: string[] }
}

export const referenceAgent = {
  searchSemanticScholar,
  searchOpenAlex,
  buildPrompt: buildReferencePrompt,
  parseResult: parseReferenceResult,
}
