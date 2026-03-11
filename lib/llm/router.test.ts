import { describe, it, expect } from 'vitest'
import { LLMRouter } from './router'

describe('LLMRouter', () => {
  it('routes planner tasks to qwen3.5-plus by default', () => {
    const router = new LLMRouter()
    expect(router.getModelId('planner')).toBe('qwen3.5-plus')
  })

  it('routes write tasks to qwen3.5-plus by default', () => {
    const router = new LLMRouter()
    expect(router.getModelId('write')).toBe('qwen3.5-plus')
  })

  it('returns fallback model for planner', () => {
    const router = new LLMRouter()
    expect(router.getFallbackModelId('planner')).toBe('glm-5')
  })

  it('accepts custom routing config override', () => {
    const router = new LLMRouter({ write: { primary: 'claude-sonnet-4-6', fallback: 'gpt-4o' } })
    expect(router.getModelId('write')).toBe('claude-sonnet-4-6')
  })
})
