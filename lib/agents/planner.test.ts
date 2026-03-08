import { describe, it, expect, vi } from 'vitest'

vi.mock('ai', () => ({
  generateObject: vi.fn(async () => ({
    object: {
      intent: 'topic',
      tasks: [
        {
          id: 't1',
          skill: 'topic',
          input: { direction: '机器学习' },
          dependsOn: [],
          sandbox: 'task',
        }
      ]
    }
  }))
}))

vi.mock('@/lib/llm/providers', () => ({
  getProvider: vi.fn(() => ({}))
}))

vi.mock('@/lib/llm/router', () => ({
  llmRouter: {
    getModelId: vi.fn(() => 'claude-sonnet-4-6'),
    getFallbackModelId: vi.fn(() => 'gpt-4o'),
  }
}))

vi.mock('@/config/llm-routing', () => ({
  defaultRoutingTable: {},
}))

import { PlannerAgent } from './planner'

describe('PlannerAgent', () => {
  it('returns a task plan with at least one task', async () => {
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
})
