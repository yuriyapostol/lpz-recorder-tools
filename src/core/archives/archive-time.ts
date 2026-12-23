export function formatArchiveTime(microseconds: bigint): string {
  const remainder = (microseconds % 1000n + 1000n) % 1000n
  const date = new Date(Number((microseconds - remainder) / 1000n))
  if (!Number.isFinite(date.getTime())) return '—'
  const digits = remainder === 0n ? '' : String(remainder).padStart(3, '0')
  return date.toISOString().slice(0, -1).replace('T', ' ') + digits
}
