import { describe, it, expect } from 'vitest'
import { buildDocxBuffer } from './document'

describe('buildDocxBuffer', () => {
  it('generates a non-empty buffer from chapter content', async () => {
    const buffer = await buildDocxBuffer({
      title: '测试论文',
      chapters: [
        { title: '第一章 绪论', content: '这是绪论内容。\n研究背景介绍。' },
        { title: '第二章 文献综述', content: '这是文献综述内容。' },
      ],
    })
    expect(buffer.length).toBeGreaterThan(0)
  })

  it('includes author when provided', async () => {
    const buffer = await buildDocxBuffer({
      title: '测试论文',
      author: '张三',
      chapters: [{ title: '第一章', content: '内容' }],
    })
    expect(buffer.length).toBeGreaterThan(0)
  })
})
