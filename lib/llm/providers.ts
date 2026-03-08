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

export function getProvider(modelId: string) {
  if (modelId.startsWith('claude'))   return anthropic(modelId)
  if (modelId.startsWith('gemini'))   return google(modelId)
  if (modelId.startsWith('gpt'))      return openai(modelId)
  if (modelId.startsWith('qwen'))     return qwen(modelId)
  if (modelId.startsWith('deepseek')) return deepseek(modelId)
  // MiniMax OpenAI-compatible API aligns best with /chat/completions.
  if (modelId.startsWith('MiniMax'))  return minimax.chat(modelId)
  return anthropic('claude-sonnet-4-6')
}
