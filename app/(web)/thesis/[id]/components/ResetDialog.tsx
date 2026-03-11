'use client'

import { useCallback, useEffect, useRef } from 'react'
import { AlertTriangle } from 'lucide-react'

interface ResetDialogProps {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  loading?: boolean
}

export default function ResetDialog({ open, onClose, onConfirm, loading }: ResetDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null)

  // 按 Escape 关闭
  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  // 防止背景滚动
  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => { document.body.style.overflow = '' }
  }, [open])

  const handleBackdropClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) onClose()
    },
    [onClose],
  )

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/20 backdrop-blur-sm"
      onClick={handleBackdropClick}
      role="dialog"
      aria-modal="true"
      aria-labelledby="reset-dialog-title"
    >
      <div
        ref={dialogRef}
        className="mx-4 w-full max-w-md rounded-2xl bg-white p-6 shadow-xl animate-in fade-in zoom-in-95 duration-200"
      >
        {/* 警告图标 */}
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-100">
          <AlertTriangle className="h-7 w-7 text-red-600" />
        </div>

        {/* 标题 */}
        <h2
          id="reset-dialog-title"
          className="text-center text-lg font-bold text-slate-900"
        >
          确定要清空当前工作台吗？
        </h2>

        {/* 描述 */}
        <p className="mt-3 text-center text-sm leading-relaxed text-slate-500">
          此操作将清除您当前的所有论文内容、生成的大纲、收集的文献以及右侧的 AI
          对话记录。该操作<span className="font-semibold text-slate-700">无法撤销</span>。
        </p>

        {/* 按钮区 */}
        <div className="mt-6 flex justify-end gap-3">
          <button
            onClick={onClose}
            disabled={loading}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            取消
          </button>
          <button
            onClick={onConfirm}
            disabled={loading}
            className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-red-700 disabled:opacity-50"
          >
            {loading ? '清除中...' : '确认清空'}
          </button>
        </div>
      </div>
    </div>
  )
}
