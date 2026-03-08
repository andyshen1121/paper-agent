import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: '论文写作 Agent',
  description: '面向高校师生与科研人员的 AI 论文写作全流程辅助工具',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="zh-CN">
      <body className="antialiased">{children}</body>
    </html>
  )
}
