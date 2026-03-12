import { NextRequest, NextResponse } from 'next/server'
import { buildDocxBuffer, ThesisDocument, ChapterContent } from '@/lib/export/document'

export async function POST(req: NextRequest) {
  const { format, chapters_content, thesis_title } = await req.json()

  const thesis: ThesisDocument = {
    title: thesis_title || '毕业论文',
    chapters: (chapters_content ?? []).map((c: ChapterContent) => ({
      title: c.title,
      content: c.content,
    })),
  }

  if (format === 'docx') {
    const buffer = await buildDocxBuffer(thesis)
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(thesis.title)}.docx"`,
      },
    })
  }

  if (format === 'markdown') {
    const md = thesis.chapters
      .map(c => `# ${c.title}\n\n${c.content}`)
      .join('\n\n---\n\n')
    return new NextResponse(md, {
      headers: {
        'Content-Type': 'text/markdown',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(thesis.title)}.md"`,
      },
    })
  }

  return NextResponse.json({ error: 'format must be docx or markdown' }, { status: 400 })
}
