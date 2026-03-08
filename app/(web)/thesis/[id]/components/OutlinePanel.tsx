'use client'

import { useState } from 'react'

interface OutlineSection {
  id: string
  title: string
  level: number
  notes: string
  sections: OutlineSection[]
}

export default function OutlinePanel({ sessionId }: { sessionId: string }) {
  const [chapters, setChapters] = useState<OutlineSection[]>([])
  const [loading, setLoading] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)

  async function generateOutline() {
    setLoading(true)
    try {
      const res = await fetch('/api/skills/outline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      })
      const data = await res.json()
      setChapters(data.chapters ?? [])
    } finally {
      setLoading(false)
    }
  }

  function renderSection(section: OutlineSection, depth = 0) {
    const isActive = activeId === section.id
    return (
      <div key={section.id}>
        <div
          onClick={() => setActiveId(isActive ? null : section.id)}
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
          className={`py-1.5 pr-2 text-sm cursor-pointer rounded flex items-start gap-1 group transition-colors ${
            isActive ? 'bg-blue-50 text-blue-700' : 'text-gray-700 hover:bg-gray-100'
          }`}
        >
          <span className="mt-0.5 text-xs text-gray-400">{section.id}</span>
          <span className="flex-1 leading-snug">{section.title}</span>
        </div>
        {isActive && section.notes && (
          <div
            style={{ paddingLeft: `${depth * 12 + 20}px` }}
            className="py-1 pr-2 text-xs text-gray-500 italic"
          >
            {section.notes}
          </div>
        )}
        {section.sections.map(s => renderSection(s, depth + 1))}
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col">
      <div className="p-4 border-b flex items-center justify-between">
        <span className="font-semibold text-gray-700 text-sm">论文大纲</span>
        <button
          onClick={generateOutline}
          disabled={loading}
          className="text-xs text-blue-600 hover:underline disabled:opacity-40"
        >
          {loading ? '生成中...' : '生成大纲'}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto py-2">
        {chapters.length === 0 ? (
          <div className="p-4 text-center">
            <p className="text-xs text-gray-400">确定论文主题后</p>
            <p className="text-xs text-gray-400">点击「生成大纲」</p>
          </div>
        ) : (
          chapters.map(ch => renderSection(ch))
        )}
      </div>
    </div>
  )
}
