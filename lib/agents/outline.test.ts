import { describe, it, expect } from 'vitest'
import { buildOutlinePrompt, parseOutlineResult } from './outline'

describe('outlineAgent', () => {
  it('buildOutlinePrompt includes title and research question', () => {
    const prompt = buildOutlinePrompt({
      thesis_title: '深度学习在医学影像诊断中的应用',
      research_question: '深度学习能否提升医学影像诊断准确率？',
      references: [],
    })
    expect(prompt).toContain('深度学习在医学影像诊断中的应用')
    expect(prompt).toContain('深度学习能否提升医学影像诊断准确率？')
  })

  it('buildOutlinePrompt includes reference titles', () => {
    const prompt = buildOutlinePrompt({
      thesis_title: '测试论文',
      research_question: '测试问题',
      references: [
        { id: '1', title: 'Deep Learning Review', authors: ['Author A'], year: 2023, source: 'Nature', gb7714: '' },
      ],
    })
    expect(prompt).toContain('Deep Learning Review')
  })

  it('parseOutlineResult parses valid JSON into OutlineOutput', () => {
    const json = JSON.stringify({
      chapters: [
        {
          id: 'ch1', title: '第一章 绪论', level: 1, notes: '研究背景',
          sections: [{ id: 'ch1-1', title: '1.1 研究背景', level: 2, notes: '介绍领域现状' }]
        }
      ],
      discipline: 'STEM',
    })
    const result = parseOutlineResult(json)
    expect(result.chapters.length).toBeGreaterThan(0)
    expect(result.chapters[0].title).toContain('第一章')
    expect(result.discipline).toBe('STEM')
    // sections should have empty nested sections array
    expect(result.chapters[0].sections[0].sections).toEqual([])
  })

  it('parseOutlineResult handles markdown-fenced JSON', () => {
    const text = '```json\n{"chapters":[{"id":"ch1","title":"第一章 绪论","level":1,"notes":"背景","sections":[]}],"discipline":"humanities"}\n```'
    const result = parseOutlineResult(text)
    expect(result.discipline).toBe('humanities')
    expect(result.chapters[0].id).toBe('ch1')
  })
})
