import { describe, it, expect } from 'vitest'
import { LLMRouter } from './router'

describe('LLMRouter', () => {
  it('routes planner tasks to Claude by default', () => {
    const router = new LLMRouter()
    expect(router.getModelId('planner')).toBe('claude-sonnet-4-6')
  })

  it('routes write tasks to Qwen by default', () => {
    const router = new LLMRouter()
    expect(router.getModelId('write')).toBe('qwen-max')
  })

  it('returns fallback model for planner', () => {
    const router = new LLMRouter()
    expect(router.getFallbackModelId('planner')).toBe('gpt-4o')
  })

  it('accepts custom routing config override', () => {
    const router = new LLMRouter({ write: { primary: 'claude-sonnet-4-6', fallback: 'gpt-4o' } })
    expect(router.getModelId('write')).toBe('claude-sonnet-4-6')
  })
})
