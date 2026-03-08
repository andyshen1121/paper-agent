import { randomUUID } from 'crypto'

export default function HomePage() {
  const sessionId = randomUUID()
  return (
    <main className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center">
      <div className="max-w-2xl mx-auto text-center px-4">
        <h1 className="text-5xl font-bold text-gray-900 mb-4">论文写作助手</h1>
        <p className="text-xl text-gray-600 mb-3">AI 驱动的毕业论文全流程辅助</p>
        <p className="text-sm text-gray-500 mb-10">
          确定主题 → 收集文献 → 规划框架 → 内容生成 → 导出论文
        </p>
        <a
          href={`/thesis/${sessionId}`}
          className="inline-block bg-blue-600 text-white px-10 py-4 rounded-xl text-lg font-semibold hover:bg-blue-700 transition-colors shadow-lg"
        >
          开始写论文
        </a>
        <p className="mt-6 text-xs text-gray-400">
          支持理工科、文科、社科 · 全程 AI 辅助 · 一键导出 Word/PDF
        </p>
      </div>
    </main>
  )
}
