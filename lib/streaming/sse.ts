/**
 * 统一 SSE 流式输出工具
 *
 * SSE format:
 *   data: {"type":"thinking","delta":"..."}\n\n
 *   data: {"type":"text","delta":"..."}\n\n
 *   data: {"type":"done",...extraFields}\n\n
 *   data: {"type":"error","message":"..."}\n\n
 */

const API_KEY = () => process.env.ALIYUN_CODING_API_KEY ?? ''
const BASE_URL = 'https://coding.dashscope.aliyuncs.com/v1'

export interface StreamOptions {
  /** Model IDs to try in order (primary, fallback) */
  models: string[]
  /** The prompt messages */
  messages: Array<{ role: string; content: string }>
  /** Max tokens for the response */
  maxTokens?: number
  /** Enable thinking/reasoning output */
  enableThinking?: boolean
  /** Timeout in ms */
  timeoutMs?: number
  /** Whether to use response_format json_object (for structured output) */
  jsonMode?: boolean
  /** Called after full text is collected; return extra fields for the "done" event */
  onComplete?: (fullText: string) => Record<string, unknown> | Promise<Record<string, unknown>>
}

export function createSSEStream(options: StreamOptions): Response {
  const {
    models,
    messages,
    maxTokens = 2000,
    enableThinking = true,
    timeoutMs = 120000,
    jsonMode = false,
    onComplete,
  } = options

  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      const emit = (obj: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`))
      }

      let fullText = ''
      let hasEmittedData = false

      async function tryStream(modelId: string): Promise<boolean> {
        const body: Record<string, unknown> = {
          model: modelId,
          messages,
          stream: true,
          max_tokens: maxTokens,
          enable_thinking: enableThinking,
        }

        // DashScope: enable_thinking 和 response_format 互斥，不能同时使用
        if (jsonMode && !enableThinking) {
          body.response_format = { type: 'json_object' }
        }

        const apiKey = API_KEY()
        if (!apiKey) {
          console.error(`[sse] ${modelId}: ALIYUN_CODING_API_KEY is not set`)
          return false
        }

        let apiRes: globalThis.Response
        try {
          apiRes = await fetch(`${BASE_URL}/chat/completions`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(timeoutMs),
          })
        } catch (err) {
          console.error(`[sse] ${modelId} fetch failed:`, err instanceof Error ? err.message : err)
          return false
        }

        if (!apiRes.ok || !apiRes.body) {
          const errText = apiRes.body ? await apiRes.text().catch(() => '') : ''
          console.error(`[sse] ${modelId} HTTP ${apiRes.status}: ${errText.slice(0, 500)}`)
          return false
        }

        const reader = apiRes.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        // 检测累计模式：某些模型 delta.content 返回的是累计全文而非增量
        let prevContent = ''
        let prevReasoning = ''

        try {
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            const lines = buffer.split('\n')
            buffer = lines.pop() ?? ''

            for (const line of lines) {
              if (!line.startsWith('data:')) continue
              const raw = line.slice(5).trim()
              if (raw === '[DONE]') continue

              let delta: Record<string, unknown> | undefined
              try {
                const parsed = JSON.parse(raw) as { choices?: Array<{ delta?: Record<string, unknown> }> }
                delta = parsed.choices?.[0]?.delta
              } catch {
                continue
              }
              if (!delta) continue

              const reasoning = delta.reasoning_content as string | null | undefined
              const content = delta.content as string | null | undefined

              if (reasoning) {
                // 去重：如果新值以旧值开头，说明是累计模式，只取增量
                const actualDelta = reasoning.startsWith(prevReasoning)
                  ? reasoning.slice(prevReasoning.length)
                  : reasoning
                prevReasoning = reasoning.startsWith(prevReasoning) ? reasoning : prevReasoning + reasoning
                if (actualDelta) {
                  hasEmittedData = true
                  emit({ type: 'thinking', delta: actualDelta })
                }
              }

              if (content) {
                // 去重：如果新值以旧值开头，说明是累计模式，只取增量
                const actualDelta = content.startsWith(prevContent)
                  ? content.slice(prevContent.length)
                  : content
                prevContent = content.startsWith(prevContent) ? content : prevContent + content
                if (actualDelta) {
                  hasEmittedData = true
                  fullText += actualDelta
                  emit({ type: 'text', delta: actualDelta })
                }
              }
            }
          }
        } catch (err) {
          // 流读取中断但已有数据输出，视为成功
          if (hasEmittedData) {
            console.warn(`[sse] ${modelId} stream interrupted after data emitted:`, err)
            return true
          }
          return false
        }

        return true
      }

      try {
        let success = false
        for (const modelId of models) {
          success = await tryStream(modelId)
          if (success || hasEmittedData) break
        }

        if (!success && !hasEmittedData) {
          const apiKey = API_KEY()
          const hint = !apiKey
            ? '（原因：ALIYUN_CODING_API_KEY 环境变量未设置）'
            : `（已尝试模型：${models.join(', ')}，请检查服务端日志）`
          emit({ type: 'error', message: `all models failed${hint}` })
          controller.close()
          return
        }

        const extraFields = onComplete ? await onComplete(fullText) : {}
        emit({ type: 'done', ...extraFields })
      } catch (err) {
        emit({ type: 'error', message: err instanceof Error ? err.message : 'stream failed' })
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'X-Accel-Buffering': 'no',
    },
  })
}
