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
