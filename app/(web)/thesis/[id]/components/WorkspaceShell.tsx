'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import ChatPanel from './ChatPanel'
import EditorPanel from './EditorPanel'
import OutlinePanel from './OutlinePanel'
import ResetDialog from './ResetDialog'
import { parseSSEResponse } from './sse-parser'
import {
  AgentTrace,
  ChapterContent,
  ChatMessage,
  NodeProgress,
  OutlineSection,
  PlannerTask,
  SkillName,
  UploadedAttachment,
} from './types'

interface ReferenceItem {
  id: string
  title: string
  authors: string[]
  year: number
  source: string
  url?: string
  doi?: string
  gb7714?: string
}

const SECTION_CONCURRENCY = 3

const STATUS_LABEL: Record<SkillName, string> = {
  topic: '正在调用选题 Agent 分析研究方向...',
  reference: '正在调用文献 Agent 检索 Semantic Scholar...',
  outline: '正在调用框架 Agent 生成章节漏斗...',
  expand: '正在解析上传论文并映射到章节结构...',
  write: '正在并发调用写作 Agent 生成正文...',
  export: '正在准备导出任务...',
  chat: '正在思考回复...',
}

function createId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
}

function flattenSections(sections: OutlineSection[]): OutlineSection[] {
  return sections.flatMap(section => [section, ...flattenSections(section.sections)])
}

function createProgressMap(sections: OutlineSection[]): Record<string, NodeProgress> {
  return flattenSections(sections).reduce<Record<string, NodeProgress>>((map, section) => {
    map[section.id] = 'pending'
    return map
  }, {})
}

function formatReferenceResult(result: Record<string, unknown>) {
  const references =
    (result.references as Array<{ id: string; title: string; authors: string[]; year: number; url?: string; doi?: string; source?: string }> | undefined) ?? []
  const directions = (result.chinese_directions as string[] | undefined) ?? []

  // Split: API-verified refs (have real URLs) vs LLM-recommended refs (no links)
  const verifiedRefs = references.filter(r => r.url)
  const llmRefs = references.filter(r => !r.url)

  const directionText = directions.slice(0, 5).map((item, index) => `${index + 1}. ${item}`).join('\n')

  let output = `已收集 ${references.length} 篇参考文献。`

  if (verifiedRefs.length > 0) {
    const lines = verifiedRefs.map((ref, idx) => {
      const authors = Array.isArray(ref.authors) ? ref.authors.slice(0, 2).join(', ') : ''
      return `${idx + 1}. ${ref.title} (${ref.year})\n   ${authors}${ref.source ? ` — ${ref.source}` : ''}\n   链接: ${ref.url}`
    }).join('\n\n')
    output += `\n\n学术数据库检索结果（链接已验证）：\n${lines}`
  }

  if (llmRefs.length > 0) {
    const lines = llmRefs.map((ref, idx) => {
      const authors = Array.isArray(ref.authors) ? ref.authors.slice(0, 2).join(', ') : ''
      return `${idx + 1}. ${ref.title} (${ref.year})\n   ${authors}${ref.source ? ` — ${ref.source}` : ''}`
    }).join('\n\n')
    output += `\n\nAI 推荐文献（请在知网/Google Scholar 自行验证）：\n${lines}`
  }

  if (directionText) {
    output += `\n\n中文检索建议：\n${directionText}`
  }

  return output
}

async function parseErrorResponse(response: Response, fallback: string): Promise<string> {
  const contentType = response.headers.get('content-type') ?? ''

  if (contentType.includes('application/json')) {
    try {
      const body = (await response.json()) as { error?: string; message?: string; requestId?: string }
      const base = body.error || body.message || fallback
      return body.requestId ? `${base} (requestId: ${body.requestId})` : base
    } catch {
      return fallback
    }
  }

  try {
    const text = (await response.text()).trim()
    if (!text) {
      return fallback
    }

    try {
      const parsed = JSON.parse(text) as { error?: string; message?: string; requestId?: string }
      const base = parsed.error || parsed.message || text
      return parsed.requestId ? `${base} (requestId: ${parsed.requestId})` : base
    } catch {
      return text
    }
  } catch {
    return fallback
  }
}

function useResizable(
  side: 'left' | 'right',
  defaultWidth: number,
  minWidth: number,
  maxWidth: number,
) {
  const [width, setWidth] = useState(defaultWidth)
  const dragging = useRef(false)
  const startX = useRef(0)
  const startWidth = useRef(defaultWidth)

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      dragging.current = true
      startX.current = e.clientX
      startWidth.current = width
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'
    },
    [width],
  )

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!dragging.current) return
      const delta = e.clientX - startX.current
      const next = side === 'left' ? startWidth.current + delta : startWidth.current - delta
      setWidth(Math.max(minWidth, Math.min(maxWidth, next)))
    }
    const onMouseUp = () => {
      dragging.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [side, minWidth, maxWidth])

  return { width, onMouseDown }
}

export default function WorkspaceShell({ sessionId }: { sessionId: string }) {
  const router = useRouter()

  // 刷新页面时跳转到新 UUID，实现新 session
  // 用 nav.startTime 标记已处理的 reload，防止客户端跳转后死循环
  useEffect(() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    if (nav?.type !== 'reload') return
    const reloadKey = String(nav.startTime)
    if (sessionStorage.getItem('handled-reload') === reloadKey) return
    sessionStorage.setItem('handled-reload', reloadKey)
    router.replace(`/thesis/${createId()}`)
  }, [router])

  const leftPanel = useResizable('left', 260, 180, 400)
  const rightPanel = useResizable('right', 350, 260, 500)
  const [thesisTitle, setThesisTitle] = useState('未命名论文')
  const [researchQuestion, setResearchQuestion] = useState('')
  const [outline, setOutline] = useState<OutlineSection[]>([])
  const [progress, setProgress] = useState<Record<string, NodeProgress>>({})
  const [chapterContents, setChapterContents] = useState<Record<string, string>>({})
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: createId(),
      role: 'assistant',
      content:
        '我是规划器 Agent。告诉我你的研究方向，或上传文献 PDF，我会把任务拆解并推进写作流程。',
    },
  ])
  const [traces, setTraces] = useState<AgentTrace[]>([])
  const [chatLoading, setChatLoading] = useState(false)
  const [outlineLoading, setOutlineLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [streamingSectionId, setStreamingSectionId] = useState<string | null>(null)
  const [highlightSignal, setHighlightSignal] = useState<{ sectionId: string; token: number } | null>(null)
  const [activeView, setActiveView] = useState<'editor' | 'literature'>('editor')
  const [references, setReferences] = useState<ReferenceItem[]>([])
  const [resetDialogOpen, setResetDialogOpen] = useState(false)
  const [resetting, setResetting] = useState(false)

  const orderedSections = useMemo(() => flattenSections(outline), [outline])

  const chapters = useMemo<ChapterContent[]>(
    () =>
      orderedSections.map(section => ({
        id: section.id,
        title: section.title,
        level: section.level,
        content: chapterContents[section.id] ?? '',
      })),
    [orderedSections, chapterContents]
  )

  // 构建传递给后端的论文上下文
  const buildClientContext = useCallback(() => ({
    thesis_title: thesisTitle === '未命名论文' ? '' : thesisTitle,
    research_question: researchQuestion,
    outline: outline.length > 0 ? { chapters: outline } : {},
    references,
    progress,
  }), [thesisTitle, researchQuestion, outline, references, progress])

  const applyTraceStatus = useCallback((traceId: string, status: AgentTrace['status']) => {
    setTraces(prev => prev.map(trace => (trace.id === traceId ? { ...trace, status } : trace)))
  }, [])

  const updateSectionProgress = useCallback((sectionId: string, status: NodeProgress) => {
    setProgress(prev => ({ ...prev, [sectionId]: status }))
  }, [])

  const upsertSectionContent = useCallback(
    (sectionId: string, content: string) => {
      setChapterContents(prev => ({ ...prev, [sectionId]: content }))
      if (content.split(/\n{2,}/).filter(Boolean).length > 1) {
        setHighlightSignal({ sectionId, token: Date.now() })
      }
    },
    [setHighlightSignal]
  )

  const runWriteForSection = useCallback(
    async (section: OutlineSection, streamingMsgId?: string) => {
      updateSectionProgress(section.id, 'generating')
      setStreamingSectionId(section.id)

      const response = await fetch('/api/skills/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          section_id: section.id,
          section_title: section.title,
          notes: section.notes,
          thesis_title: thesisTitle === '未命名论文' ? '' : thesisTitle,
          references,
        }),
      })

      if (!response.ok) {
        updateSectionProgress(section.id, 'error')
        setStreamingSectionId(null)
        throw new Error(await parseErrorResponse(response, '章节写作请求失败'))
      }

      let content = ''
      let thinkingText = ''

      await parseSSEResponse(response, {
        onThinking(delta) {
          if (streamingMsgId) {
            thinkingText += delta
            setMessages(prev =>
              prev.map(msg => (msg.id === streamingMsgId ? { ...msg, thinking: thinkingText } : msg)),
            )
          }
        },
        onText(delta) {
          content += delta
          upsertSectionContent(section.id, content)
          if (streamingMsgId) {
            setMessages(prev =>
              prev.map(msg => (msg.id === streamingMsgId ? { ...msg, content: `正在生成「${section.title}」...\n\n${content.slice(0, 200)}...` } : msg)),
            )
          }
        },
        onError(message) {
          throw new Error(message)
        },
      })

      updateSectionProgress(section.id, 'done')
      setHighlightSignal({ sectionId: section.id, token: Date.now() })
      setStreamingSectionId(null)
    },
    [sessionId, thesisTitle, references, updateSectionProgress, upsertSectionContent]
  )

  const runWithLimit = useCallback(async <T,>(items: T[], worker: (item: T) => Promise<void>) => {
    const queue = [...items]
    const workers = Array.from({ length: Math.min(SECTION_CONCURRENCY, queue.length) }, async () => {
      while (queue.length > 0) {
        const current = queue.shift()
        if (!current) {
          return
        }
        await worker(current)
      }
    })

    await Promise.all(workers)
  }, [])

  /**
   * 通用 SSE 流式 skill 调用：创建消息并实时更新 thinking + text
   * onDone 可返回替换文本，用于将原始 JSON 替换为用户友好的摘要
   */
  const runStreamingSkill = useCallback(
    async (
      url: string,
      body: Record<string, unknown>,
      onDone?: (fields: Record<string, unknown>, textContent: string) => string | void,
    ): Promise<null> => {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      if (!response.ok) {
        throw new Error(await parseErrorResponse(response, '请求失败'))
      }

      const streamingId = createId()
      setMessages(prev => [...prev, { id: streamingId, role: 'assistant', content: '', thinking: '' }])

      let thinkingText = ''
      let textContent = ''

      await parseSSEResponse(response, {
        onThinking(delta) {
          thinkingText += delta
          setMessages(prev =>
            prev.map(msg => (msg.id === streamingId ? { ...msg, thinking: thinkingText } : msg)),
          )
        },
        onText(delta) {
          textContent += delta
          setMessages(prev =>
            prev.map(msg => (msg.id === streamingId ? { ...msg, content: textContent } : msg)),
          )
        },
        onDone(fields) {
          const replacement = onDone?.(fields, textContent)
          // 如果 onDone 返回了替换文本，将消息内容替换（如将 JSON 替换为格式化摘要）
          if (typeof replacement === 'string') {
            setMessages(prev =>
              prev.map(msg => (msg.id === streamingId ? { ...msg, content: replacement } : msg)),
            )
          }
        },
        onError(message) {
          throw new Error(message)
        },
      })

      return null
    },
    [],
  )

  const runPlannerTask = useCallback(
    async (task: PlannerTask, attachment?: UploadedAttachment | null, userMessage?: string): Promise<string | null> => {
      switch (task.skill) {
        case 'topic': {
          // Ensure direction is always populated — planner LLM may return empty input
          const topicInput = { ...task.input }
          if (!topicInput.direction && userMessage) {
            topicInput.direction = userMessage
          }
          return runStreamingSkill(
            '/api/skills/topic',
            { sessionId, input: topicInput, userMessage },
            (fields, textContent) => {
              const extractedTitle = (fields.confirmed_title as string) ?? ''
              if (extractedTitle) {
                setThesisTitle(extractedTitle)
              } else {
                const titleMatch = textContent.match(/最终推荐题目[：:]\s*【?(.+?)】?\s*(?:\n|$)/)
                const title = (titleMatch?.[1] ?? '').trim()
                if (title) setThesisTitle(title)
              }
              const extractedRQ = (fields.research_question as string) ?? ''
              if (extractedRQ) {
                setResearchQuestion(extractedRQ)
              }
            },
          )
        }
        case 'reference': {
          return runStreamingSkill(
            '/api/skills/reference',
            {
              sessionId, input: task.input, userMessage,
              thesis_title: thesisTitle === '未命名论文' ? '' : thesisTitle,
              research_question: researchQuestion,
            },
            (fields) => {
              const result = fields.result as Record<string, unknown> | undefined
              if (result) {
                const refs = (result.references as ReferenceItem[] | undefined) ?? []
                if (refs.length > 0) {
                  setReferences(refs)
                }
                return formatReferenceResult(result)
              }
            },
          )
        }
        case 'outline': {
          return runStreamingSkill(
            '/api/skills/outline',
            {
              sessionId, userMessage,
              thesis_title: thesisTitle === '未命名论文' ? '' : thesisTitle,
              research_question: researchQuestion,
              references,
            },
            (fields) => {
              // 解析失败时服务端返回 parseError
              if (fields.parseError) {
                return `大纲生成完成，但 JSON 解析失败：${fields.parseError as string}\n请重试。`
              }
              const outlineResult = fields.outline as { chapters?: OutlineSection[]; discipline?: string } | undefined
              if (outlineResult?.chapters) {
                setOutline(outlineResult.chapters)
                setProgress(createProgressMap(outlineResult.chapters))
                const list = outlineResult.chapters.map((ch, i) => `${i + 1}. ${ch.title}`).join('\n')
                return `论文框架已更新：\n\n${list}\n\n左侧大纲支持拖拽调整，接下来可直接生成正文。`
              }
              return '大纲生成完成，但未能解析章节结构，请重试。'
            },
          )
        }
        case 'expand': {
          const paperText =
            (task.input.paper_text as string | undefined) ?? attachment?.text ?? attachment?.summary ?? ''

          if (!paperText.trim()) {
            return '未检测到可扩写的论文正文，请先上传 PDF 或粘贴英文小论文内容。'
          }

          return runStreamingSkill(
            '/api/skills/expand',
            { sessionId, paper_text: paperText, userMessage, outline: outline.length > 0 ? { chapters: outline } : undefined },
          )
        }
        case 'write': {
          if (orderedSections.length === 0) {
            return '请先生成论文大纲，再执行正文写作。'
          }

          const targetSectionId = task.input.section_id as string | undefined

          if (targetSectionId) {
            const target = orderedSections.find(section => section.id === targetSectionId)
            if (!target) {
              return `未找到章节 ${targetSectionId}，请检查大纲后重试。`
            }

            // Create streaming message for write thinking
            const streamingId = createId()
            setMessages(prev => [...prev, { id: streamingId, role: 'assistant', content: '', thinking: '' }])
            await runWriteForSection(target, streamingId)

            // Update final message
            setMessages(prev =>
              prev.map(msg => (msg.id === streamingId ? { ...msg, content: `章节「${target.title}」已完成生成。` } : msg)),
            )
            return null
          }

          const pendingSections = orderedSections.filter(
            section => !chapterContents[section.id] || progress[section.id] !== 'done'
          )

          if (pendingSections.length === 0) {
            return '当前所有章节都已生成，可继续润色或导出文档。'
          }

          // Create streaming message for batch write
          const streamingId = createId()
          setMessages(prev => [...prev, { id: streamingId, role: 'assistant', content: '开始并行生成...', thinking: '' }])

          await runWithLimit(pendingSections, (section) => runWriteForSection(section, streamingId))

          setMessages(prev =>
            prev.map(msg => (msg.id === streamingId ? { ...msg, content: `已完成 ${pendingSections.length} 个章节的并行生成。` } : msg)),
          )
          return null
        }
        case 'export': {
          return '文档已准备就绪，请使用编辑器顶部的导出按钮选择 Word 或 Markdown。'
        }
        case 'chat': {
          const chatInput = (task.input.message as string) ?? userMessage ?? ''
          const body: Record<string, unknown> = { sessionId, input: chatInput, context: buildClientContext() }
          // 透传 planner 注入的引导指令（前置条件失败场景）
          if (task.instruction) body.instruction = task.instruction
          return runStreamingSkill('/api/skills/chat', body)
        }
        default: {
          const exhaustiveCheck: never = task.skill
          return `暂不支持的任务类型：${exhaustiveCheck}`
        }
      }
    },
    [sessionId, thesisTitle, researchQuestion, outline, references, orderedSections, buildClientContext, runWithLimit, runWriteForSection, runStreamingSkill, chapterContents, progress]
  )

  const handleSend = useCallback(
    async (text: string, attachment?: UploadedAttachment | null) => {
      const normalized = text.trim()
      if (!normalized && !attachment) {
        return
      }

      const userContent = normalized || `已上传附件：${attachment?.filename ?? '未命名文件'}`
      const userId = createId()
      setMessages(prev => [...prev, { id: userId, role: 'user', content: userContent }])

      const planningMessage = normalized || '我上传了文件，请规划下一步论文写作任务。'

      setChatLoading(true)
      setTraces([])

      try {
        const planResponse = await fetch('/api/planner', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: planningMessage, sessionId, context: buildClientContext() }),
        })

        let plan: {
          tasks?: PlannerTask[]
          plannerModel?: string
          fallbackModel?: string
          error?: string
        }
        try {
          plan = (await planResponse.json()) as {
            tasks?: PlannerTask[]
            plannerModel?: string
            fallbackModel?: string
            error?: string
          }
        } catch {
          const textError = await planResponse.text()
          throw new Error(textError || 'planner response parse failed')
        }

        if (!planResponse.ok) {
          throw new Error(plan.error || 'planner route failed')
        }

        const tasks = plan.tasks ?? []

        if (tasks.length === 0) {
          const askModel = /你是什么模型|什么模型|哪个模型|what model|which model|model/i.test(
            planningMessage
          )
          const modelHint =
            plan.plannerModel && plan.fallbackModel
              ? `当前规划器路由模型：${plan.plannerModel}（回退：${plan.fallbackModel}）。`
              : ''

          setMessages(prev => [
            ...prev,
            {
              id: createId(),
              role: 'assistant',
              content: askModel
                ? modelHint || '当前是多模型路由模式，正在由规划器自动选择模型。'
                : `我没有识别到可执行任务。你可以直接说“先帮我生成大纲”或“开始写第一章”。${modelHint ? `\n\n${modelHint}` : ''}`,
            },
          ])
          return
        }

        const outputs: string[] = []

        for (const task of tasks) {
          const taskTraceId = `${task.id}-${Date.now()}`
          setTraces(prev => [
            ...prev,
            {
              id: taskTraceId,
              label: STATUS_LABEL[task.skill],
              status: 'running',
            },
          ])

          if (task.sandbox === 'code') {
            setTraces(prev => [
              ...prev,
              {
                id: `${taskTraceId}-sandbox`,
                label: '沙箱代码执行中...（Vercel Sandbox）',
                status: 'running',
              },
            ])
          }

          try {
            const output = await runPlannerTask(task, attachment, planningMessage)
            // null means the task handled its own message (e.g. streaming)
            if (output !== null) outputs.push(output)
            applyTraceStatus(taskTraceId, 'done')
            applyTraceStatus(`${taskTraceId}-sandbox`, 'done')
          } catch (error) {
            applyTraceStatus(taskTraceId, 'error')
            applyTraceStatus(`${taskTraceId}-sandbox`, 'error')
            throw error
          }
        }

        if (outputs.length > 0) {
          setMessages(prev => [
            ...prev,
            {
              id: createId(),
              role: 'assistant',
              content: outputs.join('\n\n'),
            },
          ])
        }
      } catch (error) {
        setMessages(prev => [
          ...prev,
          {
            id: createId(),
            role: 'assistant',
            content:
              error instanceof Error
                ? `任务执行失败：${error.message || '未知错误'}`
                : '任务执行失败，请检查配置后重试。',
          },
        ])
      } finally {
        setChatLoading(false)
      }
    },
    [sessionId, buildClientContext, applyTraceStatus, runPlannerTask]
  )

  const handleOutlineRegenerate = useCallback(async () => {
    setOutlineLoading(true)
    try {
      await handleSend('请基于当前题目重新生成论文大纲，并保持五章漏斗结构。')
    } finally {
      setOutlineLoading(false)
    }
  }, [handleSend])

  const handleOutlineReorder = useCallback((nextOutline: OutlineSection[]) => {
    setOutline(nextOutline)
  }, [])

  const handleUploadAttachment = useCallback(async (file: File): Promise<UploadedAttachment> => {
    const formData = new FormData()
    formData.append('file', file)

    const response = await fetch('/api/upload', {
      method: 'POST',
      body: formData,
    })

    if (!response.ok) {
      throw new Error(await parseErrorResponse(response, '文件上传失败'))
    }

    const data = (await response.json()) as { text?: string; url?: string; filename?: string }
    return {
      filename: data.filename ?? file.name,
      url: data.url ?? '',
      text: data.text ?? '',
      summary: (data.text ?? '').slice(0, 6000),
    }
  }, [])

  const handleQuickStart = useCallback(
    async (direction: string) => {
      if (!direction.trim()) {
        return
      }
      await handleSend(`我的研究方向是：${direction}。请先推荐可行选题并给出研究问题。`)
    },
    [handleSend]
  )

  const handleQuickExpand = useCallback(
    async (attachment: UploadedAttachment) => {
      await handleSend('我上传了英文小论文，请映射到当前大纲并开始扩写。', attachment)
    },
    [handleSend]
  )

  const handleReset = useCallback(async () => {
    setResetting(true)
    try {
      await fetch('/api/session', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      })
    } catch {
      // Redis 不可用也继续跳转
    }
    setResetting(false)
    setResetDialogOpen(false)
    // 跳转到新 UUID，实现全新 session
    router.push(`/thesis/${createId()}`)
  }, [sessionId, router])

  const handleExport = useCallback(
    async (format: 'docx' | 'markdown') => {
      setExporting(true)
      try {
        const payload = chapters
          .filter(chapter => chapter.content.trim())
          .map(chapter => ({ title: chapter.title, content: chapter.content }))

        const response = await fetch('/api/export', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ format, chapters_content: payload, thesis_title: thesisTitle }),
        })

        if (!response.ok) {
          throw new Error(await parseErrorResponse(response, '导出请求失败'))
        }

        const blob = await response.blob()
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = format === 'docx' ? `${thesisTitle || 'thesis'}.docx` : `${thesisTitle || 'thesis'}.md`
        link.click()
        URL.revokeObjectURL(url)
      } finally {
        setExporting(false)
      }
    },
    [chapters, thesisTitle]
  )

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-800">
      <aside style={{ width: leftPanel.width }} className="shrink-0 border-r border-slate-200/70 bg-slate-50/70">
        <OutlinePanel
          chapters={outline}
          loading={outlineLoading}
          progress={progress}
          onRegenerate={handleOutlineRegenerate}
          onReorder={handleOutlineReorder}
        />
      </aside>

      <div
        onMouseDown={leftPanel.onMouseDown}
        className="w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-indigo-400/40"
      />

      <main className="min-w-0 flex-1 overflow-hidden bg-slate-50">
        <EditorPanel
          thesisTitle={thesisTitle}
          onTitleChange={setThesisTitle}
          chapters={chapters}
          streamingSectionId={streamingSectionId}
          highlightSignal={highlightSignal}
          exporting={exporting}
          onExport={handleExport}
          onQuickStart={handleQuickStart}
          onUploadPaper={handleUploadAttachment}
          onQuickExpand={handleQuickExpand}
          activeView={activeView}
          onViewChange={setActiveView}
          references={references}
          onReset={() => setResetDialogOpen(true)}
        />
      </main>

      <ResetDialog
        open={resetDialogOpen}
        onClose={() => setResetDialogOpen(false)}
        onConfirm={handleReset}
        loading={resetting}
      />

      <div
        onMouseDown={rightPanel.onMouseDown}
        className="w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-indigo-400/40"
      />

      <aside style={{ width: rightPanel.width }} className="shrink-0 border-l border-slate-200/70 bg-white/80 backdrop-blur-md">
        <ChatPanel
          sessionId={sessionId}
          messages={messages}
          loading={chatLoading}
          traces={traces}
          onSend={handleSend}
          onUploadAttachment={handleUploadAttachment}
        />
      </aside>
    </div>
  )
}
