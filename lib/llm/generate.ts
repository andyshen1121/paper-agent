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
}): Promise<z.infer<T>> {
  let primaryError: unknown
  const timeoutSignal =
    typeof AbortSignal !== 'undefined' &&
    typeof AbortSignal.timeout === 'function' &&
    params.timeoutMs &&
    params.timeoutMs > 0
      ? AbortSignal.timeout(params.timeoutMs)
      : undefined

  try {
    const { object } = await generateObject({
      model: params.model,
      schema: params.schema,
      temperature: 1,
      ...(params.maxOutputTokens ? { maxOutputTokens: params.maxOutputTokens } : {}),
      ...(timeoutSignal ? { abortSignal: timeoutSignal } : {}),
      ...(params.system ? { system: params.system } : {}),
      prompt: params.prompt,
    })
    return object as z.infer<T>
  } catch (error) {
    primaryError = error
  }

  if (params.fallbackToText === false) {
    const primaryMessage =
      primaryError instanceof Error ? primaryError.message : String(primaryError ?? 'unknown')
    throw new Error(`structured generation failed (primary=${primaryMessage}; fallback=disabled)`)
  }

  try {
    // Fallback for thinking models (MiniMax, DeepSeek-R1, etc.)
    // that embed <think>...</think> blocks breaking structured output parsers
    const { text } = await generateText({
      model: params.model,
      temperature: 1,
      ...(params.maxOutputTokens ? { maxOutputTokens: params.maxOutputTokens } : {}),
      ...(timeoutSignal ? { abortSignal: timeoutSignal } : {}),
      ...(params.system ? { system: params.system } : {}),
      prompt: params.prompt + '\n\n请直接输出 JSON 对象，不要包含任何说明文字、markdown 代码块或其他内容，只输出原始 JSON。',
    })
    const json = extractJson(text)
    const parsed = JSON.parse(json)
    return params.schema.parse(parsed)
  } catch (fallbackError) {
    const primaryMessage =
      primaryError instanceof Error ? primaryError.message : String(primaryError ?? 'unknown')
    const fallbackMessage =
      fallbackError instanceof Error ? fallbackError.message : String(fallbackError ?? 'unknown')
    throw new Error(
      `structured generation failed (primary=${primaryMessage}; fallback=${fallbackMessage})`
    )
  }
}
