'use client'

import { useMemo, useState } from 'react'
import { BookOpen, ExternalLink, Search, Tag } from 'lucide-react'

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

interface LiteraturePanelProps {
  references: ReferenceItem[]
}

export default function LiteraturePanel({ references }: LiteraturePanelProps) {
  const [searchQuery, setSearchQuery] = useState('')

  const verifiedRefs = useMemo(
    () => references.filter(r => r.url),
    [references],
  )
  const llmRefs = useMemo(
    () => references.filter(r => !r.url),
    [references],
  )

  const filterRefs = (refs: ReferenceItem[]) => {
    if (!searchQuery.trim()) return refs
    const q = searchQuery.toLowerCase()
    return refs.filter(
      r =>
        r.title.toLowerCase().includes(q) ||
        r.authors.some(a => a.toLowerCase().includes(q)) ||
        r.source.toLowerCase().includes(q),
    )
  }

  const filteredVerified = filterRefs(verifiedRefs)
  const filteredLlm = filterRefs(llmRefs)
  const totalFiltered = filteredVerified.length + filteredLlm.length

  if (references.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 px-8 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-violet-50">
          <BookOpen className="h-8 w-8 text-violet-400" />
        </div>
        <h3 className="text-lg font-semibold text-slate-700">暂无参考文献</h3>
        <p className="text-sm text-slate-500">
          在右侧对话框中输入研究方向，Agent 会自动检索学术数据库并推荐文献。
        </p>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      {/* 搜索栏 */}
      <div className="px-6 py-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="搜索文献标题、作者、来源..."
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none transition focus:border-indigo-300 focus:ring-1 focus:ring-indigo-200"
          />
        </div>
        <p className="mt-2 text-xs text-slate-400">
          共 {references.length} 篇文献{searchQuery.trim() ? `，筛选出 ${totalFiltered} 篇` : ''}
        </p>
      </div>

      {/* 文献列表 */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {filteredVerified.length > 0 && (
          <section className="mb-6">
            <div className="mb-3 flex items-center gap-2">
              <Tag className="h-3.5 w-3.5 text-emerald-500" />
              <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-600">
                学术数据库检索（链接已验证）
              </h4>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-600">
                {filteredVerified.length}
              </span>
            </div>
            <div className="space-y-3">
              {filteredVerified.map(ref => (
                <RefCard key={ref.id} ref_={ref} verified />
              ))}
            </div>
          </section>
        )}

        {filteredLlm.length > 0 && (
          <section>
            <div className="mb-3 flex items-center gap-2">
              <Tag className="h-3.5 w-3.5 text-amber-500" />
              <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-600">
                AI 推荐文献（请自行验证）
              </h4>
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-600">
                {filteredLlm.length}
              </span>
            </div>
            <div className="space-y-3">
              {filteredLlm.map(ref => (
                <RefCard key={ref.id} ref_={ref} />
              ))}
            </div>
          </section>
        )}

        {totalFiltered === 0 && searchQuery.trim() && (
          <p className="py-8 text-center text-sm text-slate-400">
            未找到匹配的文献
          </p>
        )}
      </div>
    </div>
  )
}

function RefCard({ ref_, verified }: { ref_: ReferenceItem; verified?: boolean }) {
  const authorsText = ref_.authors.slice(0, 3).join(', ')
  const hasMore = ref_.authors.length > 3

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-slate-300 hover:shadow-sm">
      <h5 className="text-sm font-medium leading-snug text-slate-800">
        {ref_.title}
      </h5>
      <p className="mt-1.5 text-xs text-slate-500">
        {authorsText}{hasMore ? ' et al.' : ''} &middot; {ref_.year}{ref_.source ? ` &middot; ${ref_.source}` : ''}
      </p>

      {ref_.gb7714 && (
        <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">
          {ref_.gb7714}
        </p>
      )}

      <div className="mt-2 flex items-center gap-3">
        {verified && ref_.url && (
          <a
            href={ref_.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-indigo-600 transition hover:text-indigo-800"
          >
            <ExternalLink className="h-3 w-3" />
            打开链接
          </a>
        )}
        {ref_.doi && (
          <span className="text-xs text-slate-400">
            DOI: {ref_.doi}
          </span>
        )}
      </div>
    </div>
  )
}
