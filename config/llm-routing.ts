export type TaskType = 'planner' | 'topic' | 'reference' | 'outline' | 'expand' | 'write'

export interface ModelConfig {
  primary: string
  fallback: string
}

export type RoutingTable = Record<TaskType, ModelConfig>

export const defaultRoutingTable: RoutingTable = {
  // 意图识别 + 任务分解（DAG），需要强推理和结构化输出
  planner:   { primary: 'qwen3-max-2026-01-23', fallback: 'qwen3.5-plus' },
  // 中文学术选题，需要中文语境理解
  topic:     { primary: 'qwen3-max-2026-01-23', fallback: 'kimi-k2.5' },
  // 文献检索辅助，Kimi 检索和长上下文能力强
  reference: { primary: 'kimi-k2.5',            fallback: 'qwen3-max-2026-01-23' },
  // 章节结构生成，需要严格结构化输出
  outline:   { primary: 'qwen3-max-2026-01-23', fallback: 'qwen3.5-plus' },
  // 英文小论文解析 + 映射，需要长上下文和双语理解
  expand:    { primary: 'kimi-k2.5',            fallback: 'qwen3-max-2026-01-23' },
  // 中文学术正文生成，Qwen3 中文写作最佳
  write:     { primary: 'qwen3-max-2026-01-23', fallback: 'qwen3.5-plus' },
}
