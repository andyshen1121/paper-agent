import { describe, it, expect, vi } from 'vitest'

vi.mock('ai', () => ({
  streamText: vi.fn(() => ({
    text: Promise.resolve('这是生成的中文学术内容，介绍了研究背景和现状。'),
  }))
}))

vi.mock('@/lib/llm/providers', () => ({ getProvider: vi.fn(() => ({})) }))
vi.mock('@/lib/llm/router', () => ({
  llmRouter: { getModelId: vi.fn(() => 'qwen-max') }
}))

import { WriteAgent } from './write'

describe('WriteAgent', () => {
  it('generates chapter content as a string', async () => {
    const agent = new WriteAgent()
    const result = await agent.run({
      section_id: 'ch1-1',
      section_title: '1.1 研究背景',
      notes: '介绍深度学习发展历史和医学影像领域现状',
      thesis_title: '深度学习在医学影像诊断中的应用',
      references: [],
    })
    expect(typeof result.content).toBe('string')
    expect(result.content.length).toBeGreaterThan(0)
    expect(result.section_id).toBe('ch1-1')
  })
})
