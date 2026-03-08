import { describe, it, expect, vi } from 'vitest'

vi.mock('pdf-parse', () => ({
  default: vi.fn(async () => ({ text: 'extracted text content' }))
}))

import { extractTextFromPdf } from './pdf'

describe('extractTextFromPdf', () => {
  it('returns extracted text string', async () => {
    const result = await extractTextFromPdf(Buffer.from('fake pdf content'))
    expect(typeof result).toBe('string')
    expect(result).toBe('extracted text content')
  })
})
