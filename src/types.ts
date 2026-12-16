import type { PDFDocumentProxy } from 'pdfjs-dist'

export type Book = {
  pdf: PDFDocumentProxy
  name: string
  key: string
  original: Blob
  firstSize: Size
  sample: boolean
}
export type Size = { width: number; height: number }
export type Section = { title: string; page: number; depth: number }
export type PageInfo = Size & { text: string; lines: string[]; failed?: boolean }
export type Point = { x: number; y: number }
export type Rect = Point & { w: number; h: number }
export type Mark = {
  id: string
  page: number
  rects: Rect[]
  quote: string
  note: string
  color: string
}
export type Tool = 'select' | 'pan' | 'highlight' | 'note'
export type Clip = { quote: string; page: number; rects: Rect[]; occurrence?: number }
export type Jump = { page: number; text?: string; occurrence?: number; y?: number }
export type Go = (page: number, text?: string, occurrence?: number, y?: number) => void
export type Preference = { page: number; bookmarks: number[]; marks: Mark[] }
export type Notice = (text: string) => void
export type Mode = 'auto' | 'width' | 'fit' | number
