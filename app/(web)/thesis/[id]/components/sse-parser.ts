/**
 * 统一 SSE 流式解析器
 * 所有 skill route 返回相同格式：
 *   data: {"type":"thinking","delta":"..."}\n\n
 *   data: {"type":"text","delta":"..."}\n\n
 *   data: {"type":"done", ...extraFields}\n\n
 *   data: {"type":"error","message":"..."}\n\n
 */

export interface SSECallbacks {
  onThinking?: (delta: string) => void
  onText?: (delta: string) => void
  onDone?: (fields: Record<string, unknown>) => void
  onError?: (message: string) => void
}

export async function parseSSEResponse(response: Response, callbacks: SSECallbacks): Promise<void> {
  if (!response.body) {
    throw new Error('流式响应为空')
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      while (buffer.includes('\n\n')) {
        const idx = buffer.indexOf('\n\n')
        const line = buffer.slice(0, idx)
        buffer = buffer.slice(idx + 2)

        if (!line.startsWith('data: ')) continue
        const raw = line.slice(6)

        let chunk: Record<string, unknown>
        try {
          chunk = JSON.parse(raw)
        } catch {
          continue
        }

        switch (chunk.type) {
          case 'thinking':
            callbacks.onThinking?.(chunk.delta as string)
            break
          case 'text':
            callbacks.onText?.(chunk.delta as string)
            break
          case 'done':
            callbacks.onDone?.(chunk)
            break
          case 'error':
            callbacks.onError?.((chunk.message as string) || '流式响应出错')
            break
        }
      }
    }
  } finally {
    reader.releaseLock()
  }
}
