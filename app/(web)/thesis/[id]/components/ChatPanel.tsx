'use client'

import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { LoaderCircle, Paperclip, SendHorizonal, Sparkles, X } from 'lucide-react'
import { AgentTrace, ChatMessage, UploadedAttachment } from './types'

interface ChatPanelProps {
  sessionId: string
  messages: ChatMessage[]
  traces: AgentTrace[]
  loading: boolean
  onSend: (text: string, attachment?: UploadedAttachment | null) => Promise<void>
  onUploadAttachment: (file: File) => Promise<UploadedAttachment>
}

function TraceItem({ trace }: { trace: AgentTrace }) {
  const statusClass =
    trace.status === 'done'
      ? 'bg-emerald-500'
      : trace.status === 'error'
        ? 'bg-rose-500'
        : 'bg-indigo-500 animate-pulse'

  return (
    <div className="flex items-center gap-2 rounded-lg border border-slate-200/70 bg-white/80 px-2.5 py-1.5 text-xs text-slate-600">
      <span className={`h-2 w-2 rounded-full ${statusClass}`} />
      <span className="truncate">{trace.label}</span>
    </div>
  )
}

export default function ChatPanel({
  sessionId,
  messages,
  traces,
  loading,
  onSend,
  onUploadAttachment,
}: ChatPanelProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [input, setInput] = useState('')
  const [uploading, setUploading] = useState(false)
  const [attachment, setAttachment] = useState<UploadedAttachment | null>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, traces, loading])

  const handleAttachment = async (file?: File | null) => {
    if (!file || uploading) {
      return
    }

    setUploading(true)
    try {
      const uploaded = await onUploadAttachment(file)
      setAttachment(uploaded)
    } finally {
      setUploading(false)
    }
  }

  const handleSend = async () => {
    if ((!input.trim() && !attachment) || loading) {
      return
    }

    const payload = input
    setInput('')
    const currentAttachment = attachment
    setAttachment(null)
    await onSend(payload, currentAttachment)
  }

  return (
    <div className="flex h-full flex-col">
      <div className="sticky top-0 z-10 border-b border-slate-200/80 bg-white/70 px-4 py-3 backdrop-blur-xl">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-500 text-white">
            <Sparkles className="h-4 w-4 animate-pulse" />
          </span>
          规划器 Agent
        </div>
        <p className="mt-1 text-xs text-slate-400">会话 {sessionId.slice(0, 8)} · LLM 路由中枢在线</p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {loading && traces.length > 0 ? (
          <div className="mb-4 space-y-2">
            {traces.map(trace => (
              <TraceItem key={trace.id} trace={trace} />
            ))}
          </div>
        ) : null}

        <AnimatePresence initial={false}>
          {messages.map(message => (
            <motion.div
              key={message.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className={`mb-3 flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-6 whitespace-pre-wrap ${
                  message.role === 'user'
                    ? 'rounded-tr-sm bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow-sm'
                    : 'rounded-tl-sm bg-slate-100/70 text-slate-700'
                }`}
              >
                {message.content}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>

        {loading ? (
          <div className="mb-3 flex justify-start">
            <div className="inline-flex items-center gap-2 rounded-2xl rounded-tl-sm bg-slate-100/70 px-4 py-2 text-sm text-slate-500">
              <LoaderCircle className="h-4 w-4 animate-spin" />
              Agent 正在执行任务链...
            </div>
          </div>
        ) : null}

        <div ref={messagesEndRef} />
      </div>

      <div className="border-t border-slate-200/80 bg-white px-4 py-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
          {attachment ? (
            <div className="mb-2 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-1.5 text-xs text-slate-500">
              <span className="truncate pr-2">已附加：{attachment.filename}</span>
              <button
                onClick={() => setAttachment(null)}
                className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}

          <div className="flex items-end gap-2">
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading || loading}
              className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 px-2.5 text-slate-500 transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Paperclip className="h-4 w-4" />
            </button>

            <textarea
              value={input}
              onChange={event => setInput(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  void handleSend()
                }
              }}
              placeholder="输入研究方向、写作指令，或附加文献后直接发送..."
              rows={1}
              className="max-h-24 min-h-[36px] flex-1 resize-none rounded-xl border border-transparent bg-transparent px-2 py-2 text-sm text-slate-700 outline-none"
            />

            <button
              onClick={() => void handleSend()}
              disabled={loading || uploading || (!input.trim() && !attachment)}
              className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl bg-slate-200 px-3 text-slate-400 transition disabled:cursor-not-allowed enabled:bg-gradient-to-r enabled:from-indigo-500 enabled:to-violet-500 enabled:text-white enabled:shadow-indigo-500/30"
            >
              <SendHorizonal className="h-4 w-4" />
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.txt"
          onChange={event => handleAttachment(event.target.files?.[0])}
          className="hidden"
        />
      </div>
    </div>
  )
}

export type { UploadedAttachment }
