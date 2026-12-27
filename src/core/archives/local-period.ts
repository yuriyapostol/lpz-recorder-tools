import type { TimeRange } from '../channels/plot'

export function localDateTime(epoch: number) {
  const date = new Date(epoch)
  const wallTime = new Date(epoch - date.getTimezoneOffset() * 60_000)
  return Number.isFinite(wallTime.getTime()) ? wallTime.toISOString().slice(0, 19) : '—'
}

export function localArchivePeriod(from: string, to: string): TimeRange | undefined {
  function localEpoch(value: string) {
    const calendar = value.length === 16 ? value + ':00' : value
    const time = Date.parse(calendar)
    return Number.isFinite(time) && localDateTime(time) === calendar ? time : NaN
  }
  const start = localEpoch(from)
  const end = localEpoch(to)
  if (start < end) return { start, end }
}

export function localArchivePreset(now: number, seconds: number | null): TimeRange {
  const end = Math.floor(now / 1000) * 1000
  if (seconds !== null) return { start: end - seconds * 1000, end }
  const midnight = new Date(end)
  midnight.setHours(0, 0, 0, 0)
  const yesterday = new Date(midnight)
  yesterday.setDate(yesterday.getDate() - 1)
  return { start: yesterday.getTime(), end: midnight.getTime() }
}
