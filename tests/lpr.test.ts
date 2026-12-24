import { describe, expect, it } from 'vitest'
import { readLprBlockIntervals } from '../src/core/archives/lpr-intervals'
import { indexLprChannel } from '../src/core/archives/lpr-channel'
import { LprFormatError, parseLprArchive } from '../src/parsers/lpr'

const blockSize = 4096
const dataOffset = 12_288

function makeArchive(blockCount: number) {
  // Embed the archive in a larger buffer to exercise nonzero byte offsets.
  const bytes = new Uint8Array(7 + dataOffset + blockSize * blockCount).subarray(7)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  bytes.set(new TextEncoder().encode('LPZP'))
  view.setUint32(12, dataOffset, true)

  for (let index = 0; index < blockCount; index++) {
    const offset = dataOffset + index * blockSize
    view.setUint32(offset, blockSize, true)
    view.setUint32(offset + 132, 1_000_000, true)
  }
  return { bytes, view }
}

describe('parseLprArchive', () => {
  it('follows block links and preserves metadata and raw words per block', () => {
    const { bytes, view } = makeArchive(3)
    const firstOffset = dataOffset + blockSize
    const lastOffset = dataOffset
    const otherOffset = dataOffset + 2 * blockSize
    const encoder = new TextEncoder()
    view.setUint32(firstOffset + 12, lastOffset, true)
    view.setUint32(lastOffset + 8, firstOffset, true)
    view.setUint32(firstOffset + 20, 7, true)
    view.setUint32(lastOffset + 20, 7, true)
    view.setUint32(otherOffset + 20, 9, true)
    bytes.set(encoder.encode('Вхід А'), firstOffset + 24)
    bytes.set(encoder.encode('%'), firstOffset + 85)
    bytes.set(encoder.encode('Вхід Б'), lastOffset + 24)
    bytes.set(encoder.encode('кПа'), lastOffset + 85)
    view.setBigInt64(firstOffset + 136, 1_600_000_000_000_001n, true)
    view.setBigInt64(firstOffset + 144, 1_600_000_000_300_001n, true)
    view.setBigInt64(lastOffset + 136, 1_600_000_000_300_001n, true)
    view.setUint32(firstOffset + 152, 27, true)
    view.setInt32(firstOffset + 120, -2500, true)
    view.setInt32(firstOffset + 124, 15_250, true)
    view.setInt32(firstOffset + 156, -125, true)
    view.setUint32(firstOffset + 160, 0x4000000f, true)
    view.setUint32(firstOffset + blockSize - 4, 50, true)

    const archive = parseLprArchive(bytes)
    expect(archive.dataOffset).toBe(dataOffset)
    expect(archive.blocks.map(({ offset }) => offset)).toEqual([lastOffset, firstOffset, otherOffset])
    expect(archive.chains.map((chain) => chain.map(({ offset }) => offset))).toEqual([
      [firstOffset, lastOffset],
      [otherOffset],
    ])
    const [first, last] = archive.chains[0]
    expect(first).toMatchObject({
      channelId: 7,
      channelName: 'Вхід А',
      unit: '%',
      stepMicroseconds: 1_000_000,
      startTimeMicroseconds: 1_600_000_000_000_001n,
      endTimeMicroseconds: 1_600_000_000_300_001n,
      wordAt152: 27,
      scale: { minimum: -2.5, maximum: 15.25 },
      rawWordCount: 985,
    })
    expect(last).toMatchObject({ channelId: 7, channelName: 'Вхід Б', unit: 'кПа' })
    expect(last.scale).toBeUndefined()
    expect(last.startTimeMicroseconds).toBe(first.endTimeMicroseconds)
    expect(first.readRawWord(0) | 0).toBe(-125)
    expect(first.readRawWord(1)).toBe(0x4000000f)
    expect(first.readRawWord(first.rawWordCount - 1)).toBe(50)
    expect(() => first.readRawWord(first.rawWordCount)).toThrow(RangeError)
  })

  it('rejects truncated archives and bad block sizes', () => {
    const { bytes, view } = makeArchive(1)
    expect(() => parseLprArchive(bytes.subarray(0, 8))).toThrow(LprFormatError)
    expect(() => parseLprArchive(bytes.subarray(0, -1))).toThrow('Invalid LPR block area')
    view.setUint32(dataOffset, blockSize - 1, true)
    expect(() => parseLprArchive(bytes)).toThrow('Invalid block size')
  })

  it('rejects a skipped, out-of-range, or wrong-channel block link', () => {
    const { bytes, view } = makeArchive(2)
    const nextOffset = dataOffset + blockSize
    view.setUint32(dataOffset + 12, nextOffset, true)
    expect(() => parseLprArchive(bytes)).toThrow('Invalid next block link')
    view.setUint32(dataOffset + 12, bytes.length, true)
    expect(() => parseLprArchive(bytes)).toThrow('Invalid next block link')
    view.setUint32(dataOffset + 12, nextOffset, true)
    view.setUint32(nextOffset + 8, dataOffset, true)
    view.setUint32(nextOffset + 20, 11, true)
    expect(() => parseLprArchive(bytes)).toThrow('Invalid next block link')
  })

  it('rejects a cycle even when all of its links are reciprocal', () => {
    const { bytes, view } = makeArchive(2)
    const otherOffset = dataOffset + blockSize
    view.setUint32(dataOffset + 8, otherOffset, true)
    view.setUint32(dataOffset + 12, otherOffset, true)
    view.setUint32(otherOffset + 8, dataOffset, true)
    view.setUint32(otherOffset + 12, dataOffset, true)
    expect(() => parseLprArchive(bytes)).toThrow('contain a cycle')
  })

  it('keeps text fields within their bounds and rejects invalid UTF-8', () => {
    const { bytes } = makeArchive(1)
    bytes[dataOffset + 24] = 0xff
    expect(() => parseLprArchive(bytes)).toThrow('Invalid UTF-8')
    bytes.fill(0x41, dataOffset + 24, dataOffset + 85)
    expect(() => parseLprArchive(bytes)).toThrow('Unterminated LPR text')
  })
})

describe('readLprBlockIntervals', () => {
  it('keeps the whole-second grid across metadata changes and leaves gaps uncovered', () => {
    const { bytes, view } = makeArchive(3)
    const bounds = [[0n, 29_800_000n], [30_000_000n, 30_300_000n], [30_300_000n, 33_000_000n]]
    const words = [[12_000], [-250], [8_125, 8_450, 8_500, 999_999]]
    for (const [index, [start, end]] of bounds.entries()) {
      const offset = dataOffset + index * blockSize
      view.setBigInt64(offset + 136, start, true)
      view.setBigInt64(offset + 144, end, true)
      view.setUint32(offset + 152, 27, true)
      for (const [wordIndex, word] of words[index].entries()) {
        view.setInt32(offset + 156 + wordIndex * 4, word, true)
      }
    }

    const [oldBlock, transitionBlock, newBlock] = parseLprArchive(bytes).blocks
    const oldIntervals = Array.from(readLprBlockIntervals(oldBlock))
    expect(oldIntervals).toHaveLength(30)
    expect(oldIntervals.at(-1)?.endTimeMicroseconds).toBe(29_800_000n)
    expect(Array.from(readLprBlockIntervals(transitionBlock))).toEqual([
      { startTimeMicroseconds: 30_000_000n, endTimeMicroseconds: 30_300_000n, rawWord: 0xffffff06, value: -0.25 },
    ])
    expect(Array.from(readLprBlockIntervals(newBlock))).toEqual([
      { startTimeMicroseconds: 30_300_000n, endTimeMicroseconds: 31_000_000n, rawWord: 8_125, value: 8.125 },
      { startTimeMicroseconds: 31_000_000n, endTimeMicroseconds: 32_000_000n, rawWord: 8_450, value: 8.45 },
      { startTimeMicroseconds: 32_000_000n, endTimeMicroseconds: 33_000_000n, rawWord: 8_500, value: 8.5 },
    ])
    const channel = indexLprChannel([
      { ...oldBlock, unit: '%' }, { ...transitionBlock, unit: '%' }, { ...newBlock, unit: 'м' },
    ])
    expect(channel.length).toBe(34)
    expect(channel.at(29)).toMatchObject({ endTimeMicroseconds: 29_800_000n, unit: '%' })
    expect(channel.at(30)).toMatchObject({ startTimeMicroseconds: 30_000_000n, unit: '%' })
    expect(channel.at(31)).toMatchObject({ startTimeMicroseconds: 30_300_000n, unit: 'м', value: 8.125 })
    expect(channel.at(34)).toBeUndefined()
  })

  it('preserves unknown words and refuses to read beyond the block payload', () => {
    const { bytes, view } = makeArchive(1)
    view.setBigInt64(dataOffset + 144, 1_000_000n, true)
    view.setUint32(dataOffset + 152, 27, true)
    view.setUint32(dataOffset + 156, 0x4000000f, true)
    const [block] = parseLprArchive(bytes).blocks
    expect(Array.from(readLprBlockIntervals(block))).toEqual([
      { startTimeMicroseconds: 0n, endTimeMicroseconds: 1_000_000n, rawWord: 0x4000000f, value: null },
    ])
    expect(() => Array.from(readLprBlockIntervals({ ...block, stepMicroseconds: 3_000_000 })))
      .toThrow('Unsupported LPR value layout')
    expect(() => Array.from(readLprBlockIntervals({ ...block, endTimeMicroseconds: 986_000_000n })))
      .toThrow('LPR interval exceeds the block payload')
  })
})
