export interface BinCodeRange {
  prefix: string
  startCode: string
  endCode: string
  startNum: number
  endNum: number
  count: number
  label: string
}

export interface BinRangeSummary {
  standard: BinCodeRange[]
  donation: BinCodeRange[]
  dolly: BinCodeRange[]
  totalCount: number
}

function parseCodeParts(code: string): { prefix: string; num: number; width: number } | null {
  const match = code.trim().toUpperCase().match(/^([A-Z]+)-(\d+)$/)
  if (!match) return null
  return {
    prefix: match[1],
    num: Number.parseInt(match[2], 10),
    width: match[2].length,
  }
}

export function compressCodeList(codes: string[]): BinCodeRange[] {
  const parsed = codes
    .map((code) => ({ code: code.trim().toUpperCase(), parts: parseCodeParts(code) }))
    .filter(
      (entry): entry is { code: string; parts: NonNullable<ReturnType<typeof parseCodeParts>> } =>
        Boolean(entry.parts),
    )

  if (parsed.length === 0) return []

  // Deduplicate and sort by prefix, then numeric sequence
  const seen = new Set<string>()
  const unique = parsed.filter((item) => {
    if (seen.has(item.code)) return false
    seen.add(item.code)
    return true
  })

  unique.sort((a, b) => {
    if (a.parts.prefix !== b.parts.prefix) {
      return a.parts.prefix.localeCompare(b.parts.prefix)
    }
    return a.parts.num - b.parts.num
  })

  const ranges: BinCodeRange[] = []
  let currentStart = unique[0]
  let currentEnd = unique[0]

  const flush = () => {
    const count = currentEnd.parts.num - currentStart.parts.num + 1
    const shortEnd = String(currentEnd.parts.num).padStart(currentEnd.parts.width, '0')
    ranges.push({
      prefix: currentStart.parts.prefix,
      startCode: currentStart.code,
      endCode: currentEnd.code,
      startNum: currentStart.parts.num,
      endNum: currentEnd.parts.num,
      count,
      label: count === 1 ? currentStart.code : `${currentStart.code}–${shortEnd}`,
    })
  }

  for (let i = 1; i < unique.length; i += 1) {
    const item = unique[i]
    if (
      item.parts.prefix === currentEnd.parts.prefix &&
      item.parts.num === currentEnd.parts.num + 1
    ) {
      currentEnd = item
    } else {
      flush()
      currentStart = item
      currentEnd = item
    }
  }
  flush()

  return ranges
}

export function summarizeAssignedRanges(codes: string[]): BinRangeSummary {
  const standardCodes: string[] = []
  const donationCodes: string[] = []
  const dollyCodes: string[] = []

  for (const code of codes) {
    const upper = code.trim().toUpperCase()
    if (upper.startsWith('DON-')) donationCodes.push(upper)
    else if (upper.startsWith('DLY-')) dollyCodes.push(upper)
    else standardCodes.push(upper)
  }

  return {
    standard: compressCodeList(standardCodes),
    donation: compressCodeList(donationCodes),
    dolly: compressCodeList(dollyCodes),
    totalCount: codes.length,
  }
}

export function formatRangesCompact(ranges: BinCodeRange[], maxSegments = 2): string {
  if (ranges.length === 0) return 'None'
  const shown = ranges.slice(0, maxSegments).map((r) => r.label)
  const extra = ranges.length - shown.length
  return extra > 0 ? `${shown.join(', ')} +${extra} more` : shown.join(', ')
}

export interface StackChunk {
  id: string
  label: string
  rangeLabel: string
  codes: string[]
}

export function groupCodesIntoStacks(codes: string[], stackSize = 20): StackChunk[] {
  if (codes.length === 0) return []
  const sorted = [...codes].sort((a, b) => {
    const pa = parseCodeParts(a)
    const pb = parseCodeParts(b)
    if (!pa || !pb) return a.localeCompare(b)
    if (pa.prefix !== pb.prefix) return pa.prefix.localeCompare(pb.prefix)
    return pa.num - pb.num
  })

  const chunks: StackChunk[] = []
  for (let i = 0; i < sorted.length; i += stackSize) {
    const slice = sorted.slice(i, i + stackSize)
    const ranges = compressCodeList(slice)
    chunks.push({
      id: `stack-${i / stackSize + 1}`,
      label: `Stack ${i / stackSize + 1}`,
      rangeLabel: formatRangesCompact(ranges, 2),
      codes: slice,
    })
  }
  return chunks
}
