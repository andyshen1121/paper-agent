export type TaskType = 'planner' | 'topic' | 'reference' | 'outline' | 'expand' | 'write' | 'chat'

export interface ModelConfig {
  primary: string
  fallback: string
}

export type RoutingTable = Record<TaskType, ModelConfig>

/**
 * 可用模型（阿里云 Coding Plan）：
 * 千问: qwen3.5-plus / qwen3-max-2026-01-23 / qwen3-coder-next / qwen3-coder-plus
 * 智谱: glm-5 / glm-4.7
 * Kimi: kimi-k2.5
 * MiniMax: MiniMax-M2.5
 */
export const defaultRoutingTable: RoutingTable = {
  // 整体规划、任务分解 — 指令遵循最强(IFBench 76.5)，规划能力(Tau2-Bench 86.7)
  planner:   { primary: 'qwen3.5-plus',   fallback: 'glm-5' },
  // 选题分析、研究方向 — 原生搜索+视觉理解，HLE最高知识面广
  topic:     { primary: 'kimi-k2.5',       fallback: 'qwen3.5-plus' },
  // 文献检索、摘要 — 指令遵循强，JSON 输出稳定，中英文理解好
  reference: { primary: 'qwen3.5-plus',    fallback: 'glm-5' },
  // 大纲生成、结构设计 — 指令遵循+结构化输出最强，规划能力突出
  outline:   { primary: 'qwen3.5-plus',    fallback: 'glm-4.7' },
  // 段落展开、论证充实 — 长文本生成质量高，推理稳定，幻觉低
  expand:    { primary: 'glm-5',           fallback: 'MiniMax-M2.5' },
  // 最终润色、格式输出 — 综合写作质量最高，201语言支持，格式控制好
  write:     { primary: 'qwen3.5-plus',    fallback: 'MiniMax-M2.5' },
  // 兜底对话 — 未命中技能时的自由对话，Kimi 对话体验好，Qwen 兜底
  chat:      { primary: 'kimi-k2.5',       fallback: 'qwen3.5-plus' },
}
