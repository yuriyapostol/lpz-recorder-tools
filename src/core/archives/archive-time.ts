import { localDateTime } from './local-period'

export function formatArchiveTime(microseconds: bigint): string {
  const remainder = (microseconds % 1000n + 1000n) % 1000n
  const date = new Date(Number((microseconds - remainder) / 1000n))
  if (!Number.isFinite(date.getTime())) return '—'
  const digits = remainder === 0n ? '' : String(remainder).padStart(3, '0')
  return date.toISOString().slice(0, -1).replace('T', ' ') + digits
}

// Display only. Exports keep the full precision of the source.
export function formatArchiveSeconds(microseconds: bigint, clockOffset?: number): string {
  const rounded = Math.round(Number(microseconds) / 1_000_000)
  if (clockOffset !== undefined) return localDateTime((rounded - clockOffset) * 1000).replace('T', ' ')
  return formatArchiveTime(BigInt(rounded) * 1_000_000n).replace(/\.000$/, '')
}


// Use the browser's zone at the corrected start of the archive to place the
// wall-clock readings on the same timeline used by the graphs and exporters.
export function manualArchiveClockOffset(start: number, correction: number) {
  const correctedWall = new Date(start + correction * 1000).toISOString().slice(0, -1)
  const correctedLocal = new Date(correctedWall)
  return -correctedLocal.getTimezoneOffset() * 60 - correction
}
