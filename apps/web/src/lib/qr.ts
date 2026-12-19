import { encode } from 'uqr'

export interface QrMatrix {
  size: number
  data: boolean[][]
}

const qrCache = new Map<string, QrMatrix>()

export function getCanonicalStickerUrl(code: string): string {
  const normalized = code.trim().toUpperCase()
  return `https://arkbins.com/q/${normalized}`
}

export function getQrMatrix(value: string): QrMatrix {
  const cached = qrCache.get(value)
  if (cached) return cached
  const result = encode(value, { ecc: 'M', border: 0 })
  const matrix: QrMatrix = {
    size: result.size,
    data: result.data,
  }
  qrCache.set(value, matrix)
  return matrix
}
