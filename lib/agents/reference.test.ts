import { describe, it, expect, vi } from 'vitest'

vi.mock('ai', () => ({
  generateObject: vi.fn(async () => ({
    object: {
      chinese_directions: ['深度学习医学影像综述', '卷积神经网络在CT诊断中的应用'],
      bibtex_suggestions: [],
    }
  }))
}))

vi.mock('@/lib/llm/providers', () => ({ getProvider: vi.fn(() => ({})) }))
vi.mock('@/lib/llm/router', () => ({
  llmRouter: { getModelId: vi.fn(() => 'gemini-2.0-flash') }
}))

global.fetch = vi.fn(async () => ({
  ok: true,
  json: async () => ({
    data: [{
      paperId: '123',
      title: 'Deep Learning for Medical Imaging',
      authors: [{ name: 'LeCun Y' }],
      year: 2021,
      venue: 'Nature',
    }]
  })
})) as unknown as typeof fetch

import { ReferenceAgent } from './reference'

describe('ReferenceAgent', () => {
  it('returns references and chinese directions', async () => {
    const agent = new ReferenceAgent()
    const result = await agent.run({
      thesis_title: '深度学习在医学影像诊断中的应用',
      research_question: '深度学习能否提升医学影像诊断准确率？',
    })
    expect(Array.isArray(result.references)).toBe(true)
    expect(result.chinese_directions.length).toBeGreaterThan(0)
  })
})
