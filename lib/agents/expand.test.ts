import { describe, it, expect, vi } from 'vitest'

vi.mock('ai', () => ({
  generateObject: vi.fn(async () => ({
    object: {
      parsed: {
        problem: 'Using deep learning to improve MRI analysis',
        method: 'CNN with attention mechanism',
        conclusion: 'Achieved 95% accuracy',
        key_points: ['attention mechanism', 'data augmentation'],
      },
      chapter_mapping: [
        { chapter_id: 'ch3', content_from_paper: 'method section', gap: false },
        { chapter_id: 'ch1', content_from_paper: '', gap: true, notes: '需要补充研究背景' },
      ],
    }
  }))
}))

vi.mock('@/lib/llm/providers', () => ({ getProvider: vi.fn(() => ({})) }))
vi.mock('@/lib/llm/router', () => ({
  llmRouter: { getModelId: vi.fn(() => 'claude-sonnet-4-6') }
}))

import { ExpandAgent } from './expand'

describe('ExpandAgent', () => {
  it('parses small paper and maps to outline chapters', async () => {
    const agent = new ExpandAgent()
    const result = await agent.analyze({
      paper_text: 'Abstract: We propose a CNN-based method for medical image analysis...',
      outline_chapters: [
        { id: 'ch1', title: '第一章 绪论', level: 1, notes: '研究背景', sections: [] },
        { id: 'ch3', title: '第三章 研究方法', level: 1, notes: '研究方法', sections: [] },
      ],
    })
    expect(result.parsed.problem).toBeTruthy()
    expect(result.chapter_mapping.length).toBeGreaterThan(0)
    const gapChapter = result.chapter_mapping.find(m => m.gap)
    expect(gapChapter).toBeDefined()
  })
})
