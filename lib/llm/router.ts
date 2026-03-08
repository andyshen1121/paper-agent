import { defaultRoutingTable, RoutingTable, TaskType } from '@/config/llm-routing'

export class LLMRouter {
  private table: RoutingTable

  constructor(overrides: Partial<RoutingTable> = {}) {
    this.table = { ...defaultRoutingTable, ...overrides }
  }

  getModelId(task: TaskType): string {
    return this.table[task].primary
  }

  getFallbackModelId(task: TaskType): string {
    return this.table[task].fallback
  }
}

export const llmRouter = new LLMRouter()
