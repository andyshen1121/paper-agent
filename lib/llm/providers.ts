import { anthropic } from '@ai-sdk/anthropic'
import { google } from '@ai-sdk/google'
import { openai, createOpenAI } from '@ai-sdk/openai'

function parseRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }

  if (input instanceof URL) {
    return input.toString()
  }

  return input.url
}

const minimaxCompatFetch: typeof fetch = async (input, init) => {
  const url = parseRequestUrl(input)

  if (!url.includes('/chat/completions') || !init?.body || typeof init.body !== 'string') {
    return fetch(input, init)
  }

  try {
    const payload = JSON.parse(init.body) as Record<string, unknown>
    const patched = {
      ...payload,
      // MiniMax "特别注意": split thinking output into reasoning_details
      // to avoid <think> content polluting assistant content.
      reasoning_split: payload.reasoning_split ?? true,
    }

    return fetch(input, {
      ...init,
      body: JSON.stringify(patched),
    })
  } catch {
    return fetch(input, init)
  }
}

// 阿里云 Coding Plan — 统一接入 qwen3/glm/kimi/MiniMax
const codingPlan = createOpenAI({
  baseURL: 'https://coding.dashscope.aliyuncs.com/v1',
  apiKey: process.env.ALIYUN_CODING_API_KEY,
})

// 关闭深度思考的 Coding Plan（用于 planner 等不需要推理的场景）
const noThinkingFetch: typeof fetch = async (input, init) => {
  if (!init?.body || typeof init.body !== 'string') return fetch(input, init)
  try {
    const payload = JSON.parse(init.body) as Record<string, unknown>
    return fetch(input, { ...init, body: JSON.stringify({ ...payload, enable_thinking: false }) })
  } catch {
    return fetch(input, init)
  }
}

const codingPlanNoThinking = createOpenAI({
  baseURL: 'https://coding.dashscope.aliyuncs.com/v1',
  apiKey: process.env.ALIYUN_CODING_API_KEY,
  fetch: noThinkingFetch,
})

// 标准 DashScope（旧 Qwen 模型，保留兼容）
const qwen = createOpenAI({
  baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  apiKey: process.env.QWEN_API_KEY,
})

const deepseek = createOpenAI({
  baseURL: 'https://api.deepseek.com/v1',
  apiKey: process.env.DEEPSEEK_API_KEY,
})

const minimax = createOpenAI({
  baseURL: 'https://api.minimaxi.com/v1',
  apiKey: process.env.MINIMAX_API_KEY,
  fetch: minimaxCompatFetch,
})

export function getProvider(modelId: string, options?: { enableThinking?: boolean }) {
  if (modelId.startsWith('claude'))    return anthropic(modelId)
  if (modelId.startsWith('gemini'))    return google(modelId)
  if (modelId.startsWith('gpt'))       return openai(modelId)
  // @ai-sdk/openai v3 默认走 /responses 端点，DashScope/DeepSeek 等 OpenAI 兼容端点
  // 不支持 Responses API，必须用 .chat() 走 /chat/completions
  if (modelId.startsWith('deepseek'))  return deepseek.chat(modelId)
  // 阿里云 Coding Plan 模型（qwen3/glm/kimi 统一走 coding endpoint）
  const cp = options?.enableThinking === false ? codingPlanNoThinking : codingPlan
  if (modelId.startsWith('qwen3'))     return cp.chat(modelId)
  if (modelId.startsWith('glm'))       return cp.chat(modelId)
  if (modelId.startsWith('kimi'))      return cp.chat(modelId)
  if (modelId.startsWith('MiniMax'))   return cp.chat(modelId)
  // 旧 qwen 模型走标准 DashScope
  if (modelId.startsWith('qwen'))      return qwen.chat(modelId)
  return anthropic('claude-sonnet-4-6')
}
