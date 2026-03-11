'use client'

import { CSS } from '@dnd-kit/utilities'
import {
  DndContext,
  DragEndEvent,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable'
import { motion } from 'framer-motion'
import { RefreshCw } from 'lucide-react'
import { NodeProgress, OutlineSection } from './types'

interface OutlinePanelProps {
  chapters: OutlineSection[]
  progress: Record<string, NodeProgress>
  loading: boolean
  onRegenerate: () => Promise<void> | void
  onReorder: (chapters: OutlineSection[]) => void
}

function StatusBadge({ status }: { status: NodeProgress | undefined }) {
  if (status === 'generating') {
    return <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" aria-label="生成中" />
  }
  if (status === 'done') {
    return <span className="h-2 w-2 rounded-full bg-emerald-500" aria-label="已完成" />
  }
  if (status === 'error') {
    return <span className="h-2 w-2 rounded-full bg-rose-500" aria-label="失败" />
  }
  return <span className="h-2 w-2 rounded-full bg-slate-300" aria-label="等待中" />
}

function DragHandle() {
  return (
    <span className="inline-grid grid-cols-2 gap-[2px] text-slate-300 transition group-hover:text-slate-400">
      {Array.from({ length: 6 }).map((_, index) => (
        <span key={index} className="h-[3px] w-[3px] rounded-full bg-current" />
      ))}
    </span>
  )
}

function ChildSection({ section, progress, depth }: { section: OutlineSection; progress: Record<string, NodeProgress>; depth: number }) {
  return (
    <div className="space-y-1">
      <div
        className="group flex items-start gap-2 rounded-xl px-2 py-1.5 text-[13px] text-slate-600 transition hover:bg-white"
        style={{ paddingLeft: `${depth * 12 + 8}px` }}
      >
        <DragHandle />
        <StatusBadge status={progress[section.id]} />
        <div className="min-w-0 flex-1">
          <p className="truncate leading-5">{section.title}</p>
        </div>
      </div>

      {section.sections.length > 0 && (
        <div className="space-y-1">
          {section.sections.map(child => (
            <ChildSection key={child.id} section={child} progress={progress} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  )
}

function SortableChapter({ chapter, progress }: { chapter: OutlineSection; progress: Record<string, NodeProgress> }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: chapter.id })

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={isDragging ? 'opacity-60' : undefined}
    >
      <motion.div
        layout
        className="group space-y-1 rounded-2xl border border-transparent px-1 py-1 transition hover:border-slate-200 hover:bg-white/80"
      >
        <div
          className="flex items-start gap-2 rounded-xl px-2 py-2 text-[13px] text-slate-700"
          {...attributes}
          {...listeners}
        >
          <DragHandle />
          <StatusBadge status={progress[chapter.id]} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium leading-5">{chapter.title}</p>
            {chapter.notes ? <p className="mt-0.5 line-clamp-2 text-xs text-slate-400">{chapter.notes}</p> : null}
          </div>
        </div>

        {chapter.sections.length > 0 && (
          <div className="space-y-1 pb-1">
            {chapter.sections.map(section => (
              <ChildSection key={section.id} section={section} progress={progress} depth={1} />
            ))}
          </div>
        )}
      </motion.div>
    </div>
  )
}

export default function OutlinePanel({ chapters, progress, loading, onRegenerate, onReorder }: OutlinePanelProps) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) {
      return
    }

    const oldIndex = chapters.findIndex(chapter => chapter.id === active.id)
    const newIndex = chapters.findIndex(chapter => chapter.id === over.id)
    if (oldIndex < 0 || newIndex < 0) {
      return
    }

    onReorder(arrayMove(chapters, oldIndex, newIndex))
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200/80 px-4">
        <h2 className="text-sm font-semibold text-slate-700">论文大纲</h2>
        <button
          onClick={onRegenerate}
          disabled={loading}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 transition hover:bg-white hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          重新生成
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        {chapters.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white/60 p-4 text-center text-xs leading-6 text-slate-400">
            <p>还没有章节结构</p>
            <p>在右侧输入研究方向后点击“重新生成”</p>
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={chapters.map(chapter => chapter.id)} strategy={verticalListSortingStrategy}>
              <div className="space-y-2">
                {chapters.map(chapter => (
                  <SortableChapter key={chapter.id} chapter={chapter} progress={progress} />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        )}
      </div>

      <div className="border-t border-slate-200/80 px-4 py-3 text-xs text-slate-400">
        <span className="mr-2 inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-slate-300" />等待
        </span>
        <span className="mr-2 inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-amber-500" />生成中
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />已完成
        </span>
      </div>
    </div>
  )
}
