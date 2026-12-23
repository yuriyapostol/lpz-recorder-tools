import type { LprBlock } from '../../parsers/lpr'

const SECOND_MICROSECONDS = 1_000_000n
const VERIFIED_PAYLOAD_CODE = 27
const FIXED_POINT_SCALE = 1_000

export interface LprValueInterval {
  readonly startTimeMicroseconds: bigint
  readonly endTimeMicroseconds: bigint
  readonly rawWord: number
  readonly value: number | null
}

export function supportsLprBlockIntervals(block: LprBlock): boolean {
  return block.wordAt152 === VERIFIED_PAYLOAD_CODE && block.stepMicroseconds === Number(SECOND_MICROSECONDS)
}

/** Indexes the verified one-second format without materializing the block's samples. */
export function indexLprBlockIntervals(block: LprBlock) {
  if (!supportsLprBlockIntervals(block)) {
    throw new RangeError('Unsupported LPR value layout')
  }

  const { startTimeMicroseconds: start, endTimeMicroseconds: end } = block
  if (end <= start) {
    throw new RangeError('Invalid LPR interval bounds')
  }

  // The vendor CSV advances on whole seconds, even when metadata changes mid-second.
  const remainder = start % SECOND_MICROSECONDS
  const firstSlot = start - (remainder < 0n ? remainder + SECOND_MICROSECONDS : remainder)
  if (end > firstSlot + BigInt(block.rawWordCount) * SECOND_MICROSECONDS) {
    throw new RangeError('LPR interval exceeds the block payload')
  }

  const length = Number((end - firstSlot + SECOND_MICROSECONDS - 1n) / SECOND_MICROSECONDS)
  return {
    length,
    read(index: number): LprValueInterval {
      if (!Number.isInteger(index) || index < 0 || index >= length) {
        throw new RangeError('LPR interval index is out of range')
      }
      const slot = firstSlot + BigInt(index) * SECOND_MICROSECONDS
      const nextSlot = slot + SECOND_MICROSECONDS
      const rawWord = block.readRawWord(index)
      // Mixed high bits may encode statuses. Preserve those words without assigning a value.
      const highBits = rawWord >>> 30
      const value = highBits === 0 || highBits === 3 ? (rawWord | 0) / FIXED_POINT_SCALE : null
      return {
        startTimeMicroseconds: slot < start ? start : slot,
        endTimeMicroseconds: nextSlot > end ? end : nextSlot,
        rawWord,
        value,
      }
    },
  }
}

export function* readLprBlockIntervals(block: LprBlock): Generator<LprValueInterval> {
  const samples = indexLprBlockIntervals(block)
  for (let index = 0; index < samples.length; index++) {
    yield samples.read(index)
  }
}
