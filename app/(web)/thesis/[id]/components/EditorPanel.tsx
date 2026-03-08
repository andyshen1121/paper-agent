'use client'

import { useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, FileDown, FileText, FolderSearch, Sparkles, UploadCloud } from 'lucide-react'
import { ChapterContent, UploadedAttachment } from './types'

interface EditorPanelProps {
  thesisTitle: string
  onTitleChange: (value: string) => void
  chapters: ChapterContent[]
  streamingSectionId: string | null
  highlightSignal: { sectionId: string; token: number } | null
  exporting: boolean
  onExport: (format: 'docx' | 'markdown') => Promise<void>
  onQuickStart: (direction: string) => Promise<void>
  onUploadPaper: (file: File) => Promise<UploadedAttachment>
  onQuickExpand: (attachment: UploadedAttachment) => Promise<void>
}

function levelClass(level: number) {
  if (level <= 1) {
    return 'text-2xl font-semibold tracking-tight text-slate-900'
  }
  if (level === 2) {
    return 'text-xl font-semibold text-slate-800'
  }
  return 'text-lg font-semibold text-slate-700'
}

export default function EditorPanel({
  thesisTitle,
  onTitleChange,
  chapters,
  streamingSectionId,
  highlightSignal,
  exporting,
  onExport,
  onQuickStart,
  onUploadPaper,
  onQuickExpand,
}: EditorPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [direction, setDirection] = useState('')
  const [isDragOver, setIsDragOver] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [helperText, setHelperText] = useState('')

  const hasGeneratedContent = chapters.some(chapter => chapter.content.trim())
  const visibleChapters = chapters.filter(
    chapter => chapter.content.trim() || chapter.id === streamingSectionId
  )

  const handleQuickStart = async () => {
    if (!direction.trim()) {
      return
    }
    await onQuickStart(direction)
    setDirection('')
  }

  const handleFile = async (file?: File | null) => {
    if (!file || uploading) {
      return
    }

    setUploading(true)
    setHelperText('正在解析文献并构建扩写任务...')
    try {
      const attachment = await onUploadPaper(file)
      await onQuickExpand(attachment)
      setHelperText(`已上传 ${attachment.filename}，Agent 正在规划扩写步骤。`)
    } catch (error) {
      setHelperText(error instanceof Error ? `上传失败：${error.message}` : '上传失败，请重试。')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200/70 bg-slate-50/90 px-6 py-4 backdrop-blur">
        <input
          value={thesisTitle}
          onChange={event => onTitleChange(event.target.value)}
          className="w-full max-w-[62%] rounded-xl border border-transparent bg-transparent px-3 py-2 text-lg font-semibold tracking-tight text-slate-800 outline-none transition focus:border-slate-200 focus:bg-white"
          placeholder="输入论文题目"
        />

        <div className="flex items-center gap-2">
          <button
            onClick={() => onExport('docx')}
            disabled={exporting || !hasGeneratedContent}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-600 shadow-sm transition hover:border-slate-300 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FileDown className="h-4 w-4" />
            导出 Word (.docx)
          </button>
          <button
            onClick={() => onExport('markdown')}
            disabled={exporting || !hasGeneratedContent}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-600 shadow-sm transition hover:border-slate-300 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FileText className="h-4 w-4" />
            导出 Markdown
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-8">
        {!hasGeneratedContent ? (
          <div className="mx-auto flex max-w-3xl flex-col items-center justify-center gap-6 pt-16 text-center">
            <div className="relative">
              <div className="absolute inset-0 rounded-full bg-indigo-200/60 blur-2xl" />
              <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-sm">
                <Sparkles className="h-9 w-9 text-indigo-500" />
              </div>
            </div>

            <div>
              <h3 className="text-2xl font-semibold tracking-tight text-slate-800">开始构建你的论文工作台</h3>
              <p className="mt-2 text-sm text-slate-500">
                选择任一入口，Agent 会自动规划选题、文献、框架和正文生成流程。
              </p>
            </div>

            <div className="grid w-full gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm">
                <div className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <FolderSearch className="h-5 w-5" />
                </div>
                <h4 className="text-base font-semibold text-slate-800">从零开始</h4>
                <p className="mt-1 text-sm text-slate-500">输入研究方向，AI 推荐选题并生成研究问题。</p>

                <div className="mt-4 flex gap-2">
                  <input
                    value={direction}
                    onChange={event => setDirection(event.target.value)}
                    placeholder="例如：智能制造中的多模态缺陷检测"
                    className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none transition focus:border-indigo-300 focus:bg-white"
                  />
                  <button
                    onClick={handleQuickStart}
                    disabled={!direction.trim()}
                    className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3 py-2 text-sm font-medium text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    生成
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div
                onDragOver={event => {
                  event.preventDefault()
                  setIsDragOver(true)
                }}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={event => {
                  event.preventDefault()
                  setIsDragOver(false)
                  handleFile(event.dataTransfer.files?.[0])
                }}
                className={`rounded-2xl border-2 border-dashed bg-white p-5 text-left transition ${
                  isDragOver ? 'border-indigo-400 bg-indigo-50/50' : 'border-slate-200'
                }`}
              >
                <div className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
                  <UploadCloud className="h-5 w-5" />
                </div>
                <h4 className="text-base font-semibold text-slate-800">小论文扩写</h4>
                <p className="mt-1 text-sm text-slate-500">
                  拖拽上传英文小论文或文献 PDF（支持解析），自动映射到章节并扩展中文正文。
                </p>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-600 transition hover:border-slate-300 hover:text-slate-800"
                >
                  {uploading ? '上传解析中...' : '选择 PDF / TXT 文件'}
                </button>
              </div>
            </div>

            {helperText ? <p className="text-sm text-slate-500">{helperText}</p> : null}
          </div>
        ) : (
          <div className="mx-auto max-w-4xl rounded-2xl border border-slate-200 bg-white px-8 py-12 shadow-sm md:px-14">
            <div className="prose prose-slate max-w-none leading-loose prose-headings:mb-4 prose-headings:mt-10 prose-p:my-4">
              <AnimatePresence initial={false}>
                {visibleChapters.map(chapter => {
                  const isStreaming = chapter.id === streamingSectionId
                  const flashToken = highlightSignal?.sectionId === chapter.id ? highlightSignal.token : 0

                  return (
                    <motion.article
                      key={`${chapter.id}-${flashToken}`}
                      layout
                      initial={{ opacity: 0, y: 10 }}
                      animate={{
                        opacity: 1,
                        y: 0,
                        backgroundColor:
                          flashToken > 0
                            ? ['rgba(99,102,241,0.12)', 'rgba(99,102,241,0)']
                            : 'rgba(99,102,241,0)',
                      }}
                      transition={{ duration: 0.45 }}
                      className="rounded-xl px-3 py-2"
                    >
                      <h2 className={levelClass(chapter.level)}>{chapter.title}</h2>
                      <div className="whitespace-pre-wrap text-[15px] leading-loose text-slate-700">
                        {chapter.content || '正在生成章节内容...'}
                        {isStreaming ? (
                          <span className="ml-1 inline-block h-5 w-[2px] animate-caret-blink align-middle bg-indigo-500" />
                        ) : null}
                      </div>
                    </motion.article>
                  )
                })}
              </AnimatePresence>
            </div>
          </div>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.txt"
        onChange={event => handleFile(event.target.files?.[0])}
        className="hidden"
      />
    </div>
  )
}
