import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/llm/router', () => ({
  llmRouter: {
    getModelId: vi.fn(() => 'qwen-plus'),
    getFallbackModelId: vi.fn(() => 'qwen-turbo'),
  }
}))

vi.mock('@/config/llm-routing', () => ({
  defaultRoutingTable: {},
}))

import { PlannerAgent } from './planner'

// Mock native fetch for DashScope API calls
const mockFetch = vi.fn()

describe('PlannerAgent', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    vi.stubEnv('ALIYUN_CODING_API_KEY', 'test-key')
    vi.stubGlobal('fetch', mockFetch)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('returns a task plan with at least one task', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify({
              intent: 'topic',
              tasks: [{
                id: 't1',
                skill: 'topic',
                input: { direction: '机器学习' },
                dependsOn: [],
                sandbox: 'task',
              }]
            })
          }
        }]
      })
    })

    const planner = new PlannerAgent()
    const plan = await planner.plan('帮我确定一个关于机器学习的论文主题', {
      thesis_title: '',
      research_question: '',
      outline: {},
      references: [],
      progress: {},
      messages: [],
    })
    expect(plan.tasks.length).toBeGreaterThan(0)
    expect(plan.tasks[0].skill).toBe('topic')
  })

  it('task has required fields', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify({
              intent: 'reference',
              tasks: [{
                id: 't1',
                skill: 'reference',
                input: { query: '深度学习 医学影像' },
                dependsOn: [],
                sandbox: 'task',
              }]
            })
          }
        }]
      })
    })

    const planner = new PlannerAgent()
    const plan = await planner.plan('帮我收集参考文献', {
      thesis_title: '深度学习在医学影像中的应用',
      research_question: '深度学习能否提升诊断准确率？',
      outline: {},
      references: [],
      progress: {},
      messages: [],
    })
    const task = plan.tasks[0]
    expect(task).toHaveProperty('id')
    expect(task).toHaveProperty('skill')
    expect(task).toHaveProperty('dependsOn')
    expect(task).toHaveProperty('sandbox')
    expect(Array.isArray(task.dependsOn)).toBe(true)
  })

  it('falls back to rule-based plan when LLM fails', async () => {
    mockFetch.mockRejectedValue(new Error('network error'))

    const planner = new PlannerAgent()
    const plan = await planner.plan('帮我确定一个关于机器学习的论文主题', {
      thesis_title: '',
      research_question: '',
      outline: {},
      references: [],
      progress: {},
      messages: [],
    })
    // 所有 LLM 失败时应 fallback 到 rule-based
    expect(plan.tasks.length).toBeGreaterThan(0)
    expect(plan.intent).toBe('chat')
  })

  it('uses fast path for meta questions', async () => {
    const planner = new PlannerAgent()
    const plan = await planner.plan('你是谁', {
      thesis_title: '',
      research_question: '',
      outline: {},
      references: [],
      progress: {},
      messages: [],
    })
    expect(plan.intent).toBe('chat')
    // fast path 不调用 fetch
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('uses fast path for export requests', async () => {
    const planner = new PlannerAgent()
    const plan = await planner.plan('导出 docx', {
      thesis_title: '',
      research_question: '',
      outline: {},
      references: [],
      progress: {},
      messages: [],
    })
    expect(plan.intent).toBe('export')
    expect(mockFetch).not.toHaveBeenCalled()
  })
})
