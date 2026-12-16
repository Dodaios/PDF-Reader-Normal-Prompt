import { PDFDocument, rgb, PDFName, PDFString, PDFHexString, BlendMode } from 'pdf-lib'
import { download } from './pdf'
import { rotateRect } from './geometry'
import type { Book, Mark } from './types'

// Map normalized page rectangles back to PDF points and the native bottom-left origin.
export async function exportMarks(book: Book, marks: Mark[]) {
  const pdf = await PDFDocument.load(await book.original.arrayBuffer())
  for (const mark of marks) {
    const page = pdf.getPage(mark.page - 1)
    const box = page.getCropBox()
    const channels = mark.color
      .slice(1)
      .match(/../g)!
      .map((v) => parseInt(v, 16) / 255)
    const color = rgb(channels[0], channels[1], channels[2])
    mark.rects.forEach((rect, i) => {
      const r = rotateRect(rect, -page.getRotation().angle)
      const x = box.x + r.x * box.width,
        y = box.y + (1 - r.y - r.h) * box.height
      const width = r.w * box.width,
        height = r.h * box.height
      if (mark.quote)
        page.drawRectangle({ x, y, width, height, color, opacity: 0.5, blendMode: BlendMode.Multiply })
      if (i === 0 && mark.note) {
        const note = pdf.context.obj({
          Type: 'Annot',
          Subtype: 'Text',
          Name: 'Comment',
          Rect: [x, y + height - 20, x + 20, y + height],
          C: channels,
          T: PDFString.of('Folio'),
          Contents: PDFHexString.fromText(mark.note),
          F: 4,
        })
        const ref = pdf.context.register(note)
        if (!page.node.Annots()) page.node.set(PDFName.of('Annots'), pdf.context.obj([]))
        page.node.Annots()!.push(ref)
      }
    })
  }
  const bytes = await pdf.save()
  download(
    new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }),
    book.name.replace(/\.pdf$/i, '') + ' - annotated.pdf',
  )
}
