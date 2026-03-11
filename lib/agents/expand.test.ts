import { describe, it, expect } from 'vitest'
import { buildExpandPrompt, parseExpandResult } from './expand'

describe('expandAgent', () => {
  it('buildExpandPrompt includes paper text and outline chapters', () => {
    const prompt = buildExpandPrompt({
      paper_text: 'Abstract: We propose a CNN-based method for medical image analysis...',
      outline_chapters: [
        { id: 'ch1', title: '第一章 绪论', level: 1, notes: '研究背景', sections: [] },
        { id: 'ch3', title: '第三章 研究方法', level: 1, notes: '研究方法', sections: [] },
      ],
    })
    expect(prompt).toContain('CNN-based method')
    expect(prompt).toContain('第一章 绪论')
    expect(prompt).toContain('第三章 研究方法')
  })

  it('parseExpandResult parses valid JSON into ExpandAnalysis', () => {
    const json = JSON.stringify({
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
    })
    const result = parseExpandResult(json)
    expect(result.parsed.problem).toBeTruthy()
    expect(result.chapter_mapping.length).toBe(2)
    const gapChapter = result.chapter_mapping.find(m => m.gap)
    expect(gapChapter).toBeDefined()
    expect(gapChapter?.notes).toContain('研究背景')
  })

  it('parseExpandResult handles markdown-fenced JSON', () => {
    const text = '```json\n' + JSON.stringify({
      parsed: { problem: 'P', method: 'M', conclusion: 'C', key_points: [] },
      chapter_mapping: [],
    }) + '\n```'
    const result = parseExpandResult(text)
    expect(result.parsed.problem).toBe('P')
  })
})
