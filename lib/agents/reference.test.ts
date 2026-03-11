import { describe, it, expect, vi } from 'vitest'
import { searchSemanticScholar, searchOpenAlex, parseReferenceResult } from './reference'

describe('referenceAgent', () => {
  describe('searchSemanticScholar', () => {
    it('returns references with DOI and URL from Semantic Scholar API', async () => {
      global.fetch = vi.fn(async () => ({
        ok: true,
        json: async () => ({
          data: [{
            paperId: '123',
            title: 'Deep Learning for Medical Imaging',
            authors: [{ name: 'LeCun Y' }],
            year: 2021,
            venue: 'Nature',
            externalIds: { DOI: '10.1038/s41586-021-001' },
            url: 'https://semanticscholar.org/paper/123',
          }]
        })
      })) as unknown as typeof fetch

      const refs = await searchSemanticScholar('deep learning medical imaging')
      expect(refs.length).toBe(1)
      expect(refs[0].title).toBe('Deep Learning for Medical Imaging')
      expect(refs[0].doi).toBe('10.1038/s41586-021-001')
      expect(refs[0].url).toBe('https://doi.org/10.1038/s41586-021-001')
    })

    it('returns empty array on API failure', async () => {
      global.fetch = vi.fn(async () => ({
        ok: false,
        json: async () => ({}),
      })) as unknown as typeof fetch

      const refs = await searchSemanticScholar('test query')
      expect(refs).toEqual([])
    })
  })

  describe('searchOpenAlex', () => {
    it('returns references with DOI and open access URL', async () => {
      global.fetch = vi.fn(async () => ({
        ok: true,
        json: async () => ({
          results: [{
            id: 'https://openalex.org/W123456',
            doi: 'https://doi.org/10.1002/aenm.202101112',
            title: 'Rational Design of Coating Ions in Cathodes',
            publication_year: 2021,
            authorships: [
              { author: { display_name: 'Youngjin Kim' } },
              { author: { display_name: 'Hyoju Park' } },
            ],
            primary_location: {
              source: { display_name: 'Advanced Energy Materials' },
              landing_page_url: 'https://onlinelibrary.wiley.com/doi/10.1002/aenm.202101112',
            },
            open_access: {
              oa_url: 'https://europepmc.org/articles/PMC123456',
            },
          }]
        })
      })) as unknown as typeof fetch

      const refs = await searchOpenAlex('nickel cathode coating')
      expect(refs.length).toBe(1)
      expect(refs[0].title).toBe('Rational Design of Coating Ions in Cathodes')
      expect(refs[0].authors).toEqual(['Youngjin Kim', 'Hyoju Park'])
      expect(refs[0].year).toBe(2021)
      expect(refs[0].doi).toBe('10.1002/aenm.202101112')
      // Prefers open access URL over DOI link
      expect(refs[0].url).toBe('https://europepmc.org/articles/PMC123456')
      expect(refs[0].source).toBe('Advanced Energy Materials')
      expect(refs[0].id).toBe('oalex-W123456')
    })

    it('falls back to DOI link when no OA URL', async () => {
      global.fetch = vi.fn(async () => ({
        ok: true,
        json: async () => ({
          results: [{
            id: 'https://openalex.org/W999',
            doi: 'https://doi.org/10.1234/test',
            title: 'Test Paper',
            publication_year: 2023,
            authorships: [{ author: { display_name: 'Author A' } }],
            primary_location: {
              source: { display_name: 'Test Journal' },
              landing_page_url: 'https://example.com/paper',
            },
            open_access: { oa_url: null },
          }]
        })
      })) as unknown as typeof fetch

      const refs = await searchOpenAlex('test')
      expect(refs[0].url).toBe('https://doi.org/10.1234/test')
    })

    it('returns empty array on API failure', async () => {
      global.fetch = vi.fn(async () => ({
        ok: false,
        json: async () => ({}),
      })) as unknown as typeof fetch

      const refs = await searchOpenAlex('test')
      expect(refs).toEqual([])
    })
  })

  describe('parseReferenceResult', () => {
    it('parses valid LLM output with recommendations and directions', () => {
      const text = JSON.stringify({
        english_keywords: ['deep learning', 'medical imaging'],
        recommended_references: [
          {
            title: 'A Survey on Deep Learning in Medical Imaging',
            authors: 'Zhang Y, Chen X',
            year: 2023,
            source: 'IEEE TMI',
          }
        ],
        chinese_directions: ['深度学习医学影像综述', '卷积神经网络在CT诊断中的应用'],
      })
      const apiRefs = [
        { id: 'oalex-W123', title: 'Deep Learning', authors: ['LeCun'], year: 2021, source: 'Nature', url: 'https://doi.org/10.1234/test', gb7714: '' },
      ]
      const result = parseReferenceResult(text, apiRefs)
      expect(result.references.length).toBe(2) // 1 API + 1 LLM
      expect(result.chinese_directions.length).toBe(2)
      // API refs have url, LLM refs don't
      expect(result.references[0].url).toBe('https://doi.org/10.1234/test')
      expect(result.references[1].url).toBeUndefined()
    })

    it('deduplicates references by title', () => {
      const text = JSON.stringify({
        recommended_references: [
          { title: 'Deep Learning', authors: 'LeCun', year: 2021, source: 'Nature' }
        ],
        chinese_directions: [],
      })
      const apiRefs = [
        { id: '123', title: 'Deep Learning', authors: ['LeCun'], year: 2021, source: 'Nature', gb7714: '' },
      ]
      const result = parseReferenceResult(text, apiRefs)
      expect(result.references.length).toBe(1)
    })

    it('returns API refs on invalid JSON', () => {
      const apiRefs = [
        { id: '1', title: 'Test', authors: ['A'], year: 2020, source: 'S', gb7714: '' },
      ]
      const result = parseReferenceResult('not json', apiRefs)
      expect(result.references.length).toBe(1)
      expect(result.chinese_directions).toEqual([])
    })
  })
})
