'use client'

import { useRouter } from 'next/navigation'
import {
  ArrowRight,
  BookOpenCheck,
  Compass,
  FileSearch,
  FileText,
  LibraryBig,
} from 'lucide-react'

const PROCESS_STEPS = [
  { icon: Compass, label: '确定主题', desc: '明确研究问题与范围' },
  { icon: FileSearch, label: '收集文献', desc: '聚合英文文献与中文检索方向' },
  { icon: LibraryBig, label: '规划框架', desc: '生成漏斗式章节结构' },
  { icon: FileText, label: '扩写 / 生成', desc: '并行产出章节正文' },
  { icon: BookOpenCheck, label: '导出文档', desc: '一键导出 Word 与 Markdown' },
]

export default function HomePage() {
  const router = useRouter()

  function handleStart() {
    router.push(`/thesis/${crypto.randomUUID()}`)
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-white">
      <div className="pointer-events-none absolute left-1/2 top-[-180px] h-[520px] w-[860px] -translate-x-1/2 rounded-full bg-gradient-to-r from-indigo-300/35 via-violet-300/25 to-sky-300/30 blur-3xl" />
      <div className="pointer-events-none absolute left-[12%] top-[200px] h-48 w-48 rounded-full bg-indigo-200/30 blur-3xl" />
      <div className="pointer-events-none absolute right-[10%] top-[300px] h-56 w-56 rounded-full bg-violet-200/30 blur-3xl" />

      <section className="relative mx-auto flex min-h-screen w-full max-w-6xl flex-col justify-center px-6 py-20">
        <div className="max-w-3xl">
          <p className="mb-4 inline-flex items-center rounded-full border border-slate-200 bg-white/80 px-3 py-1 text-xs font-medium text-slate-500 shadow-sm">
            AI Thesis Workspace
          </p>
          <h1 className="text-5xl font-extrabold tracking-tight text-transparent bg-gradient-to-r from-indigo-600 to-violet-600 bg-clip-text md:text-6xl">
            论文写作 Agent
          </h1>
          <p className="mt-5 text-lg text-slate-600 md:text-xl">
            面向高校师生与科研人员的 AI 论文写作全流程辅助工具
          </p>
        </div>

        <div className="mt-10 grid gap-3 md:grid-cols-5">
          {PROCESS_STEPS.map(step => (
            <div
              key={step.label}
              className="group rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-slate-300"
            >
              <div className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-lg bg-slate-50 text-indigo-600">
                <step.icon className="h-4 w-4" />
              </div>
              <p className="text-sm font-semibold text-slate-800">{step.label}</p>
              <p className="mt-1 text-xs leading-5 text-slate-500">{step.desc}</p>
            </div>
          ))}
        </div>

        <div className="mt-12">
          <button
            onClick={handleStart}
            className="group inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 px-8 py-4 text-lg font-semibold text-white shadow-[0_16px_40px_-20px_rgba(79,70,229,0.65)] transition hover:shadow-indigo-500/30"
          >
            进入工作台
            <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
          </button>
        </div>
      </section>
    </main>
  )
}
