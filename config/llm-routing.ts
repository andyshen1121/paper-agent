export type TaskType = 'planner' | 'topic' | 'reference' | 'outline' | 'expand' | 'write'

export interface ModelConfig {
  primary: string
  fallback: string
}

export type RoutingTable = Record<TaskType, ModelConfig>

export const defaultRoutingTable: RoutingTable = {
  planner:   { primary: 'claude-sonnet-4-6',  fallback: 'gpt-4o' },
  topic:     { primary: 'claude-sonnet-4-6',  fallback: 'gpt-4o' },
  reference: { primary: 'gemini-2.0-flash',   fallback: 'claude-sonnet-4-6' },
  outline:   { primary: 'claude-sonnet-4-6',  fallback: 'qwen-max' },
  expand:    { primary: 'claude-sonnet-4-6',  fallback: 'gpt-4o' },
  write:     { primary: 'qwen-max',           fallback: 'deepseek-chat' },
}
