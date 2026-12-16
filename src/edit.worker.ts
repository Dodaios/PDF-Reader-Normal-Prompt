import { init } from '@embedpdf/pdfium'
import wasm from '@embedpdf/pdfium/pdfium.wasm?url'
import { rewritePdf } from './pdfWriter'
import type { Change } from './changes'

self.onmessage = async ({
  data,
}: {
  data: { file: Blob; changes: Change[]; fallbackUrl?: string }
}) => {
  try {
    const response = await fetch(wasm)
    if (!response.ok) throw new Error('The PDF editor could not load.')
    const api = await init({ wasmBinary: await response.arrayBuffer() })
    api.PDFiumExt_Init()
    const font = data.fallbackUrl
      ? new Uint8Array(await (await fetch(data.fallbackUrl)).arrayBuffer())
      : undefined
    const edited = rewritePdf(api, new Uint8Array(await data.file.arrayBuffer()), data.changes, font)
    self.postMessage({ edited }, { transfer: [edited.buffer] })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Could not write changes.' })
  }
}
