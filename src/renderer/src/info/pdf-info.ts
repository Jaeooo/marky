import type { PDFDocumentProxy } from 'pdfjs-dist'
import { pageSize, plainValue } from './details'

export interface PdfInfo {
  pages: number
  /** Of the first page, in millimetres. */
  size: ReturnType<typeof pageSize>
  title: string
  author: string
  subject: string
  keywords: string
  creator: string
  producer: string
  created: Date | null
  changed: Date | null
  encrypted: boolean
  /** What a protected file does not allow. */
  forbidden: ('print' | 'copy' | 'edit')[]
}

/** What a PDF says about itself. Reads the first page only, however long the document is. */
export async function readPdfInfo(doc: PDFDocumentProxy): Promise<PdfInfo> {
  const [{ PDFDateString, PermissionFlag }, metadata, permissions, page] = await Promise.all([
    import('pdfjs-dist'),
    // Damaged metadata does not take the page count with it.
    doc.getMetadata().catch(() => null),
    doc.getPermissions(),
    doc.getPage(1)
  ])
  const info = (metadata?.info ?? {}) as Record<string, unknown>
  const { width, height } = page.getViewport({ scale: 1 })
  const date = (value: unknown): Date | null =>
    typeof value === 'string' ? PDFDateString.toDateObject(value) : null
  return {
    pages: doc.numPages,
    size: pageSize(width, height),
    title: plainValue(info.Title),
    author: plainValue(info.Author),
    subject: plainValue(info.Subject),
    keywords: plainValue(info.Keywords),
    creator: plainValue(info.Creator),
    producer: plainValue(info.Producer),
    created: date(info.CreationDate),
    changed: date(info.ModDate),
    encrypted: Boolean(info.EncryptFilterName),
    forbidden: permissions
      ? (
          [
            ['print', PermissionFlag.PRINT],
            ['copy', PermissionFlag.COPY],
            ['edit', PermissionFlag.MODIFY_CONTENTS]
          ] as const
        )
          .filter(([, flag]) => !permissions.includes(flag))
          .map(([name]) => name)
      : []
  }
}
