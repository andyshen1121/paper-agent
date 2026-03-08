'use client'

import { useState, useRef, useEffect } from 'react'

interface Message {
  role: 'user' | 'assistant'
  content: string
}

export default function ChatPanel({ sessionId }: { sessionId: string }) {
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'assistant',
      content: '你好！我是你的论文写作助手。请告诉我你的专业和研究方向，我来帮你确定论文主题。\n\n例如：「我是计算机专业，想研究机器学习在医学影像中的应用」'
    }
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  async function sendMessage() {
    if (!input.trim() || loading) return

    const userMsg: Message = { role: 'user', content: input }
    setMessages(prev => [...prev, userMsg])
    setInput('')
    setLoading(true)

    try {
      const planRes = await fetch('/api/planner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: input, sessionId }),
      })

      if (!planRes.ok) throw new Error('Planner failed')
      const plan = await planRes.json()

      if (plan.tasks?.length > 0) {
        const task = plan.tasks[0]
        const skillRes = await fetch(`/api/skills/${task.skill}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, input: task.input }),
        })

        if (!skillRes.ok) throw new Error(`Skill ${task.skill} failed`)
        const result = await skillRes.json()

        setMessages(prev => [...prev, {
          role: 'assistant',
          content: formatResult(task.skill, result),
        }])
      }
    } catch {
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: '出现错误，请稍后重试。如问题持续，请检查网络连接。',
      }])
    } finally {
      setLoading(false)
    }
  }

  function formatResult(skill: string, result: Record<string, unknown>): string {
    switch (skill) {
      case 'topic': {
        const title = result.confirmed_title as string
        const rq = result.research_question as string
        const candidates = (result.candidates as Array<{ title: string; angle: string }>) ?? []
        const list = candidates.slice(0, 3).map((c, i) => `${i + 1}. ${c.title}（${c.angle}）`).join('\n')
        return `已为你确定论文题目：\n\n**${title}**\n\n研究问题：${rq}\n\n其他候选题目：\n${list}\n\n接下来我可以帮你收集参考文献，或者直接规划论文框架。请告诉我下一步。`
      }
      case 'reference': {
        const refs = (result.references as Array<{ title: string }>) ?? []
        const dirs = (result.chinese_directions as string[]) ?? []
        return `已找到 ${refs.length} 篇英文参考文献。\n\n中文文献搜索建议（在知网/万方搜索）：\n${dirs.slice(0, 5).map((d, i) => `${i + 1}. ${d}`).join('\n')}\n\n是否继续规划论文框架？`
      }
      case 'outline': {
        const chapters = (result.chapters as Array<{ title: string }>) ?? []
        const list = chapters.map((c, i) => `${i + 1}. ${c.title}`).join('\n')
        return `论文框架已生成：\n\n${list}\n\n大纲已显示在左侧面板。是否开始生成各章节内容？`
      }
      default:
        return '操作完成，请查看编辑器面板。'
    }
  }

  return (
    <div className="h-full flex flex-col">
      <div className="p-4 border-b bg-blue-600 text-white">
        <h2 className="font-semibold">AI 助手</h2>
        <p className="text-xs text-blue-200 mt-0.5">Session: {sessionId.slice(0, 8)}...</p>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-xs lg:max-w-sm rounded-2xl px-4 py-2 text-sm whitespace-pre-wrap ${
              m.role === 'user'
                ? 'bg-blue-600 text-white rounded-br-sm'
                : 'bg-gray-100 text-gray-800 rounded-bl-sm'
            }`}>
              {m.content}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="bg-gray-100 rounded-2xl rounded-bl-sm px-4 py-2 text-sm text-gray-500">
              <span className="animate-pulse">AI 正在思考...</span>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="p-4 border-t bg-white">
        <div className="flex gap-2">
          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && !e.shiftKey && sendMessage()}
            placeholder="输入你的研究方向或指令..."
            className="flex-1 border rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            disabled={loading}
          />
          <button
            onClick={sendMessage}
            disabled={loading || !input.trim()}
            className="bg-blue-600 text-white px-4 py-2 rounded-xl text-sm font-medium disabled:opacity-40 hover:bg-blue-700 transition-colors"
          >
            发送
          </button>
        </div>
      </div>
    </div>
  )
}
