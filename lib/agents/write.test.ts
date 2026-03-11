import { describe, it, expect } from 'vitest'
import { buildWritePrompt } from './write'

describe('writeAgent', () => {
  it('buildWritePrompt includes section title and thesis title', () => {
    const prompt = buildWritePrompt({
      section_id: 'ch1-1',
      section_title: '1.1 研究背景',
      notes: '介绍深度学习发展历史和医学影像领域现状',
      thesis_title: '深度学习在医学影像诊断中的应用',
      references: [],
    })
    expect(prompt).toContain('1.1 研究背景')
    expect(prompt).toContain('深度学习在医学影像诊断中的应用')
    expect(prompt).toContain('介绍深度学习发展历史和医学影像领域现状')
  })

  it('buildWritePrompt includes references when provided', () => {
    const prompt = buildWritePrompt({
      section_id: 'ch1-1',
      section_title: '1.1 研究背景',
      notes: '背景介绍',
      thesis_title: '测试论文',
      references: [
        { id: '1', title: 'Deep Learning Review', authors: ['LeCun'], year: 2021, source: 'Nature', gb7714: '' },
      ],
    })
    expect(prompt).toContain('LeCun')
    expect(prompt).toContain('2021')
    expect(prompt).toContain('Deep Learning Review')
  })

  it('buildWritePrompt includes previous sections when provided', () => {
    const prompt = buildWritePrompt({
      section_id: 'ch1-2',
      section_title: '1.2 研究现状',
      notes: '综述',
      thesis_title: '测试论文',
      references: [],
      previous_sections: '前文已介绍了研究背景。',
    })
    expect(prompt).toContain('前文已介绍了研究背景。')
  })
})
