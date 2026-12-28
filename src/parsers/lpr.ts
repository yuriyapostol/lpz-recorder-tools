import type { PlotScale } from '../core/channels/plot'

const BLOCK_SIZE = 4096
const DATA_OFFSET_FIELD = 12
const PAYLOAD_OFFSET = 156
const WORD_SIZE = 4
const RAW_WORD_COUNT = (BLOCK_SIZE - PAYLOAD_OFFSET) / WORD_SIZE
const LPZP_SIGNATURE = 0x4c505a50
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

export interface LprBlock {
  readonly offset: number
  readonly previousOffset: number
  readonly nextOffset: number
  readonly channelId: number
  readonly channelName: string
  readonly unit: string
  readonly stepMicroseconds: number
  readonly startTimeMicroseconds: bigint
  readonly endTimeMicroseconds: bigint
  readonly wordAt152: number
  readonly scale?: PlotScale
  readonly rawWordCount: number
  /** Returns an unsigned payload word. Its presence does not establish a measurement. */
  readRawWord(index: number): number
}

export interface LprRecorderMetadata {
  readonly deviceName?: string
  readonly deviceType?: string
  readonly serialNumber?: string
  readonly manufacturedOn?: string
  readonly firmwareVersion?: string
}

export interface LprArchive {
  readonly dataOffset: number
  readonly copiedAtSeconds?: number
  readonly recorder?: LprRecorderMetadata
  readonly blocks: readonly LprBlock[]
  readonly chains: readonly (readonly LprBlock[])[]
}

export class LprFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LprFormatError'
  }
}

export function readLprHeader(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.byteLength < DATA_OFFSET_FIELD + WORD_SIZE || view.getUint32(0) !== LPZP_SIGNATURE) {
    throw new LprFormatError('Missing LPZP header')
  }
  const dataOffset = view.getUint32(DATA_OFFSET_FIELD, true)
  const copiedAtSeconds = view.getUint32(8, true)
  if (dataOffset !== 12288 || view.byteLength < dataOffset) return { dataOffset, copiedAtSeconds }

  function field(from: number) {
    const slot = bytes.subarray(from, from + 32)
    const end = slot.indexOf(0)
    if (end <= 0) return
    try { return utf8.decode(slot.subarray(0, end)).trim() || undefined } catch { return undefined }
  }

  return {
    dataOffset, copiedAtSeconds,
    deviceType: field(32),
    serialNumber: field(64),
    manufacturedOn: field(96),
    firmwareVersion: field(128),
    deviceName: field(160),
  }
}

/** Reads the observed LPZP block layout. Payload reads borrow the input bytes. */
export function parseLprArchive(bytes: Uint8Array): LprArchive {
  const { dataOffset, copiedAtSeconds, deviceName, deviceType, serialNumber, manufacturedOn, firmwareVersion } = readLprHeader(bytes)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (
    dataOffset < BLOCK_SIZE ||
    dataOffset > view.byteLength ||
    dataOffset % BLOCK_SIZE !== 0 ||
    (view.byteLength - dataOffset) % BLOCK_SIZE !== 0
  ) {
    throw new LprFormatError('Invalid LPR block area')
  }

  const blocks: LprBlock[] = []
  const blocksByOffset = new Map<number, LprBlock>()
  for (let offset = dataOffset; offset < view.byteLength; offset += BLOCK_SIZE) {
    const block = readBlock(bytes, view, offset)
    blocks.push(block)
    blocksByOffset.set(offset, block)
  }

  for (const block of blocks) {
    if (block.nextOffset !== 0) {
      const next = blocksByOffset.get(block.nextOffset)
      if (
        !next ||
        next.previousOffset !== block.offset ||
        next.channelId !== block.channelId
      ) {
        throw new LprFormatError(`Invalid next block link at byte ${block.offset}`)
      }
    }
    if (block.previousOffset !== 0) {
      const previous = blocksByOffset.get(block.previousOffset)
      if (!previous || previous.nextOffset !== block.offset) {
        throw new LprFormatError(`Invalid previous block link at byte ${block.offset}`)
      }
    }
  }

  const chains: LprBlock[][] = []
  let reachableBlocks = 0
  for (const root of blocks) {
    if (root.previousOffset !== 0) continue

    const chain: LprBlock[] = []
    let block: LprBlock | undefined = root
    // Reciprocal links give each block at most one predecessor. A cycle has no root.
    while (block) {
      chain.push(block)
      block = blocksByOffset.get(block.nextOffset)
    }
    chains.push(chain)
    reachableBlocks += chain.length
  }
  if (reachableBlocks !== blocks.length) {
    throw new LprFormatError('LPR block links contain a cycle')
  }

  const recorder = { deviceName, deviceType, serialNumber, manufacturedOn, firmwareVersion }
  return { dataOffset, copiedAtSeconds, blocks, chains, recorder: Object.values(recorder).some(Boolean) ? recorder : undefined }
}

function readBlock(bytes: Uint8Array, view: DataView, offset: number): LprBlock {
  if (view.getUint32(offset, true) !== BLOCK_SIZE) {
    throw new LprFormatError(`Invalid block size at byte ${offset}`)
  }

  const wordAt152 = view.getUint32(offset + 152, true)
  const stepMicroseconds = view.getUint32(offset + 132, true)
  const minimum = view.getInt32(offset + 120, true) / 1000
  const maximum = view.getInt32(offset + 124, true) / 1000
  const scale = wordAt152 === 27 && stepMicroseconds === 1_000_000 && minimum < maximum ? { minimum, maximum } : undefined

  return {
    offset,
    previousOffset: view.getUint32(offset + 8, true),
    nextOffset: view.getUint32(offset + 12, true),
    channelId: view.getUint32(offset + 20, true),
    channelName: readText(bytes, offset + 24, offset + 85),
    unit: readText(bytes, offset + 85, offset + 132),
    stepMicroseconds,
    startTimeMicroseconds: view.getBigInt64(offset + 136, true),
    endTimeMicroseconds: view.getBigInt64(offset + 144, true),
    wordAt152,
    ...(scale && { scale }),
    rawWordCount: RAW_WORD_COUNT,
    readRawWord(index: number): number {
      if (!Number.isInteger(index) || index < 0 || index >= RAW_WORD_COUNT) {
        throw new RangeError('LPR payload word index is out of range')
      }
      return view.getUint32(offset + PAYLOAD_OFFSET + index * WORD_SIZE, true)
    },
  }
}

function readText(bytes: Uint8Array, from: number, to: number): string {
  const field = bytes.subarray(from, to)
  const end = field.indexOf(0)
  if (end === -1) {
    throw new LprFormatError(`Unterminated LPR text at byte ${from}`)
  }
  try {
    return utf8.decode(field.subarray(0, end))
  } catch {
    throw new LprFormatError(`Invalid UTF-8 in LPR text at byte ${from}`)
  }
}
