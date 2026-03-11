import { generateObject, generateText, LanguageModel } from 'ai'
import { z } from 'zod'

function extractJson(text: string): string {
  // Strip <think>...</think> blocks (MiniMax / DeepSeek thinking models)
  const stripped = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim()

  // Prefer fenced json blocks when available.
  const fenced = stripped.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)
  if (fenced?.[1]) {
    return fenced[1].trim()
  }

  // Extract first JSON object or array (non-greedy).
  const objectMatch = stripped.match(/\{[\s\S]*\}/)
  if (objectMatch?.[0]) {
    return objectMatch[0]
  }

  const arrayMatch = stripped.match(/\[[\s\S]*\]/)
  if (arrayMatch?.[0]) {
    return arrayMatch[0]
  }

  return stripped
}

export async function safeGenerateObject<T extends z.ZodTypeAny>(params: {
  model: LanguageModel
  schema: T
  system?: string
  prompt: string
  maxOutputTokens?: number
  timeoutMs?: number
  fallbackToText?: boolean
  fallbackModel?: LanguageModel
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  providerOptions?: Record<string, Record<string, any>>
}): Promise<z.infer<T>> {
  const models: LanguageModel[] = params.fallbackModel
    ? [params.model, params.fallbackModel]
    : [params.model]

  const errors: string[] = []

  // DashScope 要求 prompt 中包含 "json" 关键词才能使用 json_object response_format
  const prompt = params.prompt.toLowerCase().includes('json')
    ? params.prompt
    : params.prompt + '\n\n请以 JSON 格式输出。'

  for (const model of models) {
    const makeTimeoutSignal = () =>
      typeof AbortSignal !== 'undefined' &&
      typeof AbortSignal.timeout === 'function' &&
      params.timeoutMs &&
      params.timeoutMs > 0
        ? AbortSignal.timeout(params.timeoutMs)
        : undefined

    // 1) Try structured output (generateObject)
    try {
      const { object } = await generateObject({
        model,
        schema: params.schema,
        temperature: 1,
        ...(params.maxOutputTokens ? { maxOutputTokens: params.maxOutputTokens } : {}),
        ...(makeTimeoutSignal() ? { abortSignal: makeTimeoutSignal() } : {}),
        ...(params.system ? { system: params.system } : {}),
        ...(params.providerOptions ? { providerOptions: params.providerOptions } : {}),
        prompt,
      })
      return object as z.infer<T>
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error ?? 'unknown'))
    }

    if (params.fallbackToText === false) continue

    // 2) Fallback: generateText + JSON extraction (same model)
    try {
      const { text } = await generateText({
        model,
        temperature: 1,
        ...(params.maxOutputTokens ? { maxOutputTokens: params.maxOutputTokens } : {}),
        ...(makeTimeoutSignal() ? { abortSignal: makeTimeoutSignal() } : {}),
        ...(params.system ? { system: params.system } : {}),
        ...(params.providerOptions ? { providerOptions: params.providerOptions } : {}),
        prompt: prompt + '\n\n请直接输出 JSON 对象，不要包含任何说明文字、markdown 代码块或其他内容，只输出原始 JSON。',
      })
      const json = extractJson(text)
      const parsed = JSON.parse(json)
      return params.schema.parse(parsed)
    } catch (fallbackError) {
      errors.push(fallbackError instanceof Error ? fallbackError.message : String(fallbackError ?? 'unknown'))
    }
  }

  throw new Error(`structured generation failed (${errors.join('; ')})`)
}
