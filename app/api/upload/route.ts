import { NextRequest, NextResponse } from 'next/server'
import { put } from '@vercel/blob'
import { extractTextFromPdf } from '@/lib/parsers/pdf'

export async function POST(req: NextRequest) {
  const formData = await req.formData()
  const file = formData.get('file') as File | null

  if (!file) {
    return NextResponse.json({ error: 'No file provided' }, { status: 400 })
  }

  const isPdf = file.name.endsWith('.pdf')
  const isTxt = file.name.endsWith('.txt')

  if (!isPdf && !isTxt) {
    return NextResponse.json({ error: 'Only PDF and TXT files supported' }, { status: 400 })
  }

  const bytes = await file.arrayBuffer()
  const buffer = Buffer.from(bytes)

  let text = ''
  if (isPdf) {
    try {
      text = await extractTextFromPdf(buffer)
    } catch {
      return NextResponse.json(
        { error: 'Failed to parse PDF. Please try a different file.' },
        { status: 422 }
      )
    }
  } else {
    text = buffer.toString('utf-8')
  }

  const blob = await put(file.name, buffer, { access: 'public' })

  return NextResponse.json({ text, url: blob.url, filename: file.name })
}
