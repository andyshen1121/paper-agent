import { describe, it, expect, vi } from 'vitest'

vi.mock('ai', () => ({
  generateObject: vi.fn(async () => ({
    object: {
      candidates: [
        { title: '深度学习在医学影像诊断中的应用研究', angle: '技术应用', feasibility: '高', innovation: '融合注意力机制' },
      ],
      confirmed_title: '深度学习在医学影像诊断中的应用研究',
      research_question: '深度学习能否提升医学影像诊断的准确率？',
    }
  }))
}))

vi.mock('@/lib/llm/providers', () => ({ getProvider: vi.fn(() => ({})) }))
vi.mock('@/lib/llm/router', () => ({
  llmRouter: { getModelId: vi.fn(() => 'claude-sonnet-4-6') }
}))

import { TopicAgent } from './topic'

describe('TopicAgent', () => {
  it('generates candidates with title and research question', async () => {
    const agent = new TopicAgent()
    const result = await agent.run({ direction: '机器学习', major: '计算机科学', discipline: 'STEM' })
    expect(result.candidates.length).toBeGreaterThan(0)
    expect(result.confirmed_title).toBeTruthy()
    expect(result.research_question).toBeTruthy()
  })
})
