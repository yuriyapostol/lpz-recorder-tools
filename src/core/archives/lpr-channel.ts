import type { LprBlock } from '../../parsers/lpr'
import { indexLprBlockIntervals, supportsLprBlockIntervals } from './lpr-intervals'

export function indexLprChannel(chain: readonly LprBlock[]) {
  const blocks: { offset: number; unit: string; intervals: ReturnType<typeof indexLprBlockIntervals> }[] = []
  let length = 0
  let unsupported = false
  let lastEnd: bigint | undefined
  for (const block of chain) {
    if (!supportsLprBlockIntervals(block)) {
      unsupported = true
      continue
    }
    const intervals = indexLprBlockIntervals(block)
    if (lastEnd !== undefined && block.startTimeMicroseconds < lastEnd) {
      throw new RangeError('LPR channel time bounds overlap')
    }
    blocks.push({ offset: length, unit: block.unit, intervals })
    length += intervals.length
    lastEnd = block.endTimeMicroseconds
  }
  return {
    length,
    unsupported,
    at(index: number) {
      if (!Number.isInteger(index) || index < 0 || index >= length) return
      let low = 0, high = blocks.length - 1
      while (low < high) {
        const middle = Math.ceil((low + high) / 2)
        if (blocks[middle].offset <= index) low = middle
        else high = middle - 1
      }
      const block = blocks[low]
      return { ...block.intervals.read(index - block.offset), unit: block.unit }
    },
  }
}
