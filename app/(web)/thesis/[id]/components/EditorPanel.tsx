'use client'

import { useState } from 'react'

interface ChapterContent {
  title: string
  content: string
}

export default function EditorPanel({ sessionId }: { sessionId: string }) {
  const [chapters, setChapters] = useState<ChapterContent[]>([])
  const [exporting, setExporting] = useState(false)

  async function exportDoc(format: 'docx' | 'markdown') {
    setExporting(true)
    try {
      const res = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, format, chapters_content: chapters }),
      })
      if (!res.ok) throw new Error('Export failed')
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = format === 'docx' ? 'thesis.docx' : 'thesis.md'
      a.click()
      URL.revokeObjectURL(url)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="h-full flex flex-col">
      <div className="p-4 border-b flex items-center justify-between bg-white sticky top-0 z-10">
        <span className="font-semibold text-gray-700">论文编辑器</span>
        <div className="flex gap-2">
          <button
            onClick={() => exportDoc('markdown')}
            disabled={exporting || chapters.length === 0}
            className="text-xs border border-gray-300 px-3 py-1.5 rounded-lg hover:bg-gray-50 disabled:opacity-40 transition-colors"
          >
            导出 Markdown
          </button>
          <button
            onClick={() => exportDoc('docx')}
            disabled={exporting || chapters.length === 0}
            className="text-xs bg-blue-600 text-white px-3 py-1.5 rounded-lg hover:bg-blue-700 disabled:opacity-40 transition-colors"
          >
            {exporting ? '导出中...' : '导出 Word'}
          </button>
        </div>
      </div>

      <div className="flex-1 p-6 overflow-y-auto">
        {chapters.length === 0 ? (
          <div className="text-gray-400 text-center mt-32">
            <div className="text-6xl mb-4">📄</div>
            <p className="text-lg font-medium">论文内容将在这里显示</p>
            <p className="text-sm mt-2">在右侧与 AI 对话，按流程推进：</p>
            <div className="mt-4 text-sm space-y-1">
              <p>1️⃣ 确定论文主题</p>
              <p>2️⃣ 收集参考文献</p>
              <p>3️⃣ 生成论文框架</p>
              <p>4️⃣ 生成章节内容</p>
              <p>5️⃣ 导出 Word/PDF</p>
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto prose prose-sm">
            {chapters.map((ch, i) => (
              <div key={i} className="mb-8">
                <h2 className="text-lg font-bold text-gray-900 border-b pb-2 mb-3">{ch.title}</h2>
                <div className="text-gray-700 leading-relaxed whitespace-pre-wrap">{ch.content}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
