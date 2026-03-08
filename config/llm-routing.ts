export type TaskType = 'planner' | 'topic' | 'reference' | 'outline' | 'expand' | 'write'

export interface ModelConfig {
  primary: string
  fallback: string
}

export type RoutingTable = Record<TaskType, ModelConfig>

export const defaultRoutingTable: RoutingTable = {
  planner:   { primary: 'MiniMax-M2.5-highspeed', fallback: 'MiniMax-M2.5' },
  topic:     { primary: 'MiniMax-M2.5-highspeed', fallback: 'MiniMax-M2.5' },
  reference: { primary: 'MiniMax-M2.5-highspeed', fallback: 'MiniMax-M2.5' },
  outline:   { primary: 'MiniMax-M2.5-highspeed', fallback: 'MiniMax-M2.5' },
  expand:    { primary: 'MiniMax-M2.5-highspeed', fallback: 'MiniMax-M2.5' },
  write:     { primary: 'MiniMax-M2.5-highspeed', fallback: 'MiniMax-M2.5' },
}
