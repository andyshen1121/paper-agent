import { anthropic } from '@ai-sdk/anthropic'
import { google } from '@ai-sdk/google'
import { openai, createOpenAI } from '@ai-sdk/openai'

const qwen = createOpenAI({
  baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  apiKey: process.env.QWEN_API_KEY,
})

const deepseek = createOpenAI({
  baseURL: 'https://api.deepseek.com/v1',
  apiKey: process.env.DEEPSEEK_API_KEY,
})

export function getProvider(modelId: string) {
  if (modelId.startsWith('claude'))   return anthropic(modelId)
  if (modelId.startsWith('gemini'))   return google(modelId)
  if (modelId.startsWith('gpt'))      return openai(modelId)
  if (modelId.startsWith('qwen'))     return qwen(modelId)
  if (modelId.startsWith('deepseek')) return deepseek(modelId)
  return anthropic('claude-sonnet-4-6')
}
