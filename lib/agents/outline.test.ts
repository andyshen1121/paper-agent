import { describe, it, expect, vi } from 'vitest'

vi.mock('ai', () => ({
  generateObject: vi.fn(async () => ({
    object: {
      chapters: [
        {
          id: 'ch1', title: '第一章 绪论', level: 1, notes: '研究背景',
          sections: [{ id: 'ch1-1', title: '1.1 研究背景', level: 2, notes: '介绍领域现状', sections: [] }]
        }
      ],
      discipline: 'STEM',
    }
  }))
}))

vi.mock('@/lib/llm/providers', () => ({ getProvider: vi.fn(() => ({})) }))
vi.mock('@/lib/llm/router', () => ({
  llmRouter: { getModelId: vi.fn(() => 'claude-sonnet-4-6') }
}))

import { OutlineAgent } from './outline'

describe('OutlineAgent', () => {
  it('generates funnel-structured outline with chapter 1', async () => {
    const agent = new OutlineAgent()
    const result = await agent.run({
      thesis_title: '深度学习在医学影像诊断中的应用',
      research_question: '深度学习能否提升医学影像诊断准确率？',
      references: [],
    })
    expect(result.chapters.length).toBeGreaterThan(0)
    expect(result.chapters[0].title).toContain('第一章')
    expect(result.discipline).toBeTruthy()
  })
})
