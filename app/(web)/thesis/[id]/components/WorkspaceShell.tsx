'use client'

import { useCallback, useMemo, useState } from 'react'
import { consumeStream, parseJsonEventStream, uiMessageChunkSchema } from 'ai'
import ChatPanel from './ChatPanel'
import EditorPanel from './EditorPanel'
import OutlinePanel from './OutlinePanel'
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

const SECTION_CONCURRENCY = 3

const STATUS_LABEL: Record<SkillName, string> = {
  topic: '正在调用选题 Agent 分析研究方向...',
  reference: '正在调用文献 Agent 检索 Semantic Scholar...',
  outline: '正在调用框架 Agent 生成章节漏斗...',
  expand: '正在解析上传论文并映射到章节结构...',
  write: '正在并发调用写作 Agent 生成正文...',
  export: '正在准备导出任务...',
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

function formatTopicResult(result: Record<string, unknown>) {
  const title = (result.confirmed_title as string | undefined) ?? ''
  const researchQuestion = (result.research_question as string | undefined) ?? ''
  const candidates = (result.candidates as Array<{ title: string; angle: string }> | undefined) ?? []

  const candidateText = candidates
    .slice(0, 3)
    .map((candidate, index) => `${index + 1}. ${candidate.title}（${candidate.angle}）`)
    .join('\n')

  return `已完成选题建议。\n\n推荐题目：${title}\n研究问题：${researchQuestion}\n\n备选方向：\n${candidateText || '暂无'}`
}

function formatReferenceResult(result: Record<string, unknown>) {
  const references =
    (result.references as Array<{ title: string; authors: string[]; year: number }> | undefined) ?? []
  const directions = (result.chinese_directions as string[] | undefined) ?? []

  const directionText = directions.slice(0, 5).map((item, index) => `${index + 1}. ${item}`).join('\n')
  const sampleReferences = references
    .slice(0, 3)
    .map(reference => `- ${reference.title} (${reference.year})`)
    .join('\n')

  return `已收集 ${references.length} 篇英文文献。\n\n示例文献：\n${sampleReferences || '- 暂无'}\n\n中文检索建议：\n${directionText || '暂无'}`
}

function formatOutlineResult(chapters: OutlineSection[]) {
  const list = chapters.map((chapter, index) => `${index + 1}. ${chapter.title}`).join('\n')
  return `论文框架已更新：\n\n${list}\n\n左侧大纲支持拖拽调整，接下来可直接生成正文。`
}

function formatExpandResult(result: Record<string, unknown>) {
  const parsed =
    (result.parsed as
      | {
          problem?: string
          method?: string
          conclusion?: string
        }
      | undefined) ?? {}
  const mapping =
    (result.chapter_mapping as Array<{ chapter_id: string; gap: boolean; notes?: string }> | undefined) ?? []

  const mappedSummary = mapping
    .slice(0, 5)
    .map(item => `${item.chapter_id}: ${item.gap ? '需要补充新写' : '可从上传论文扩展'}`)
    .join('\n')

  return `小论文解析完成。\n\n问题：${parsed.problem ?? '未提取'}\n方法：${parsed.method ?? '未提取'}\n结论：${parsed.conclusion ?? '未提取'}\n\n章节映射：\n${mappedSummary || '暂无'}`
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

export default function WorkspaceShell({ sessionId }: { sessionId: string }) {
  const [thesisTitle, setThesisTitle] = useState('未命名论文')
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
    async (section: OutlineSection) => {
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
        }),
      })

      if (!response.ok) {
        updateSectionProgress(section.id, 'error')
        setStreamingSectionId(null)
        throw new Error(await parseErrorResponse(response, '章节写作请求失败'))
      }

      if (!response.body) {
        updateSectionProgress(section.id, 'error')
        setStreamingSectionId(null)
        throw new Error('流式响应为空')
      }

      let content = ''

      await consumeStream({
        stream: parseJsonEventStream({ stream: response.body, schema: uiMessageChunkSchema }).pipeThrough(
          new TransformStream({
            transform(part) {
              if (!part.success) {
                throw part.error
              }

              if (part.value.type === 'text-delta') {
                content += part.value.delta
                upsertSectionContent(section.id, content)
                return
              }

              if (part.value.type === 'error') {
                throw new Error(part.value.errorText)
              }
            },
          })
        ),
        onError(error) {
          throw error
        },
      })

      updateSectionProgress(section.id, 'done')
      setHighlightSignal({ sectionId: section.id, token: Date.now() })
      setStreamingSectionId(null)
    },
    [sessionId, updateSectionProgress, upsertSectionContent]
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

  const runPlannerTask = useCallback(
    async (task: PlannerTask, attachment?: UploadedAttachment | null) => {
      switch (task.skill) {
        case 'topic': {
          const response = await fetch('/api/skills/topic', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId, input: task.input }),
          })

          if (!response.ok) {
            throw new Error(await parseErrorResponse(response, '选题请求失败'))
          }

          const result = (await response.json()) as Record<string, unknown>
          const title = (result.confirmed_title as string | undefined) ?? ''
          if (title) {
            setThesisTitle(title)
          }
          return formatTopicResult(result)
        }
        case 'reference': {
          const response = await fetch('/api/skills/reference', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId, input: task.input }),
          })

          if (!response.ok) {
            throw new Error(await parseErrorResponse(response, '文献请求失败'))
          }

          const result = (await response.json()) as Record<string, unknown>
          return formatReferenceResult(result)
        }
        case 'outline': {
          const response = await fetch('/api/skills/outline', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId }),
          })

          if (!response.ok) {
            throw new Error(await parseErrorResponse(response, '大纲请求失败'))
          }

          const result = (await response.json()) as { chapters?: OutlineSection[] }
          const chaptersFromAgent = result.chapters ?? []
          setOutline(chaptersFromAgent)
          setProgress(createProgressMap(chaptersFromAgent))
          return formatOutlineResult(chaptersFromAgent)
        }
        case 'expand': {
          const paperText =
            (task.input.paper_text as string | undefined) ?? attachment?.text ?? attachment?.summary ?? ''

          if (!paperText.trim()) {
            return '未检测到可扩写的论文正文，请先上传 PDF 或粘贴英文小论文内容。'
          }

          const response = await fetch('/api/skills/expand', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId, paper_text: paperText }),
          })

          if (!response.ok) {
            throw new Error(await parseErrorResponse(response, '扩写请求失败'))
          }

          const result = (await response.json()) as Record<string, unknown>
          return formatExpandResult(result)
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
            await runWriteForSection(target)
            return `章节「${target.title}」已完成生成。`
          }

          const pendingSections = orderedSections.filter(
            section => !chapterContents[section.id] || progress[section.id] !== 'done'
          )

          if (pendingSections.length === 0) {
            return '当前所有章节都已生成，可继续润色或导出文档。'
          }

          await runWithLimit(pendingSections, runWriteForSection)
          return `已完成 ${pendingSections.length} 个章节的并行生成。`
        }
        case 'export': {
          return '文档已准备就绪，请使用编辑器顶部的导出按钮选择 Word 或 Markdown。'
        }
        default: {
          const exhaustiveCheck: never = task.skill
          return `暂不支持的任务类型：${exhaustiveCheck}`
        }
      }
    },
    [sessionId, orderedSections, runWithLimit, runWriteForSection, chapterContents, progress]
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
          body: JSON.stringify({ message: planningMessage, sessionId }),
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
            const output = await runPlannerTask(task, attachment)
            outputs.push(output)
            applyTraceStatus(taskTraceId, 'done')
            applyTraceStatus(`${taskTraceId}-sandbox`, 'done')
          } catch (error) {
            applyTraceStatus(taskTraceId, 'error')
            applyTraceStatus(`${taskTraceId}-sandbox`, 'error')
            throw error
          }
        }

        setMessages(prev => [
          ...prev,
          {
            id: createId(),
            role: 'assistant',
            content: outputs.join('\n\n'),
          },
        ])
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
    [sessionId, applyTraceStatus, runPlannerTask]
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
          body: JSON.stringify({ sessionId, format, chapters_content: payload }),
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
    [chapters, sessionId, thesisTitle]
  )

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-800">
      <aside className="w-[260px] shrink-0 border-r border-slate-200/70 bg-slate-50/70">
        <OutlinePanel
          chapters={outline}
          loading={outlineLoading}
          progress={progress}
          onRegenerate={handleOutlineRegenerate}
          onReorder={handleOutlineReorder}
        />
      </aside>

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
        />
      </main>

      <aside className="w-[350px] shrink-0 border-l border-slate-200/70 bg-white/80 backdrop-blur-md">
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
