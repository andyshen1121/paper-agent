export type NodeProgress = 'pending' | 'generating' | 'done' | 'error'

export interface OutlineSection {
  id: string
  title: string
  level: number
  notes: string
  sections: OutlineSection[]
}

export interface ChapterContent {
  id: string
  title: string
  level: number
  content: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  thinking?: string
}

export interface AgentTrace {
  id: string
  label: string
  status: 'running' | 'done' | 'error'
}

export interface UploadedAttachment {
  filename: string
  url: string
  text: string
  summary?: string
}

export type SkillName = 'topic' | 'reference' | 'outline' | 'expand' | 'write' | 'export' | 'chat'

export interface PlannerTask {
  id: string
  skill: SkillName
  input: Record<string, unknown>
  instruction?: string
  dependsOn: string[]
  sandbox: 'code' | 'task'
}
