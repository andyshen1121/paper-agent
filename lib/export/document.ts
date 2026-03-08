import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  AlignmentType,
} from 'docx'

export interface ChapterContent {
  title: string
  content: string
}

export interface ThesisDocument {
  title: string
  author?: string
  chapters: ChapterContent[]
}

export async function buildDocxBuffer(thesis: ThesisDocument): Promise<Buffer> {
  const children: Paragraph[] = []

  children.push(
    new Paragraph({
      text: thesis.title,
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 400 },
    })
  )

  if (thesis.author) {
    children.push(
      new Paragraph({
        text: thesis.author,
        alignment: AlignmentType.CENTER,
        spacing: { after: 800 },
      })
    )
  }

  for (const chapter of thesis.chapters) {
    children.push(
      new Paragraph({
        text: chapter.title,
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 400, after: 200 },
      })
    )

    const paragraphs = chapter.content.split('\n').filter(p => p.trim())
    for (const para of paragraphs) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: para, size: 24 })],
          spacing: { after: 200 },
          indent: { firstLine: 480 },
        })
      )
    }
  }

  const doc = new Document({
    sections: [{ properties: {}, children }],
  })

  return Packer.toBuffer(doc)
}
