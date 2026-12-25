import { readLprBlockIntervals, supportsLprBlockIntervals } from '../archives/lpr-intervals'
import { readLprHeader, type LprArchive } from '../../parsers/lpr'
import type { LiveChannel } from './live-channel'
import type { KnownPlotScale, PlotPoint, TimeRange } from './plot'

export const backfillChunkMs = 5 * 60_000
const retryDelays = [20_000, 60_000]

interface Job extends TimeRange {
  status: 'pending' | 'loading' | BackfillCoverage | 'failed'
  failures: number
  retryAt: number
  missing?: TimeRange[]
  received?: boolean
}

export type BackfillCoverage = 'filled' | 'partial' | 'empty'

export interface ArchivedReading extends PlotPoint {
  coverageEnd: number
}

export function createBackfillQueue() {
  let jobs: Job[] = []

  function add(start: number, end: number) {
    start = Math.ceil(start / 1000) * 1000
    end = Math.floor(end / 1000) * 1000
    if (start >= end) return
    function addChunks(from: number, to: number) {
      while (to > from) {
        const start = Math.max(from, to - backfillChunkMs)
        jobs.push({ start, end: to, status: 'pending', failures: 0, retryAt: 0 })
        to = start
      }
    }
    for (const job of [...jobs]) {
      if (job.end <= start) continue
      if (job.start >= end) break
      addChunks(start, job.start)
      start = Math.max(start, job.end)
    }
    addChunks(start, end)
    jobs.sort((a, b) => a.start - b.start)
  }

  return {
    add,
    prune(before: number) {
      jobs = jobs.filter(job => job.end > Math.ceil(before / 1000) * 1000)
      for (const job of jobs) {
        // Loading jobs keep immutable request bounds until their response is discarded or clipped.
        if (job.status !== 'loading') job.start = Math.max(job.start, Math.ceil(before / 1000) * 1000)
        if (job.missing && !job.missing.some(range => range.end > before)) job.status = 'filled'
      }
    },
    contains(job: Job) { return jobs.includes(job) },
    next(before: number, now: number) {
      for (let index = jobs.length - 1; index >= 0; index--) {
        const job = jobs[index]
        if (job.end <= before) break
        if (job.status === 'pending' && job.retryAt <= now) return job
      }
    },
    nextDue(before: number) {
      return jobs.reduce((earliest, job) => job.end > before && job.status === 'pending'
        ? Math.min(earliest, job.retryAt) : earliest, Infinity)
    },
    begin(job: Job) { job.status = 'loading' },
    finish(job: Job, result: BackfillCoverage | 'canceled' | 'error', now: number, missing?: TimeRange[]) {
      if (!jobs.includes(job)) return
      if (missing) job.missing = missing
      if (result === 'filled' || result === 'partial') job.received = true
      if (result === 'canceled') {
        job.status = 'pending'
      } else if (result === 'error' || result === 'partial' || result === 'empty') {
        const delay = retryDelays[job.failures++]
        job.status = delay === undefined ? (result === 'error' ? 'failed' : result) : 'pending'
        job.retryAt = now + (delay ?? 0)
      } else {
        job.status = result
      }
    },
    summary(before: number) {
      const visible = jobs.filter(job => job.end > before)
      return {
        loading: visible.some(job => job.status === 'loading'),
        pending: visible.some(job => job.status === 'pending'),
        received: visible.some(job => job.received),
        unavailable: visible.filter(job => job.status === 'failed' || job.status === 'empty' || job.status === 'partial').length,
      }
    },
  }
}

/** Union of intervals lacking a numerical archive reading in any requested channel. */
export function missingArchiveRanges(
  points: ReadonlyMap<string, readonly ArchivedReading[]>, keys: readonly string[], range: TimeRange,
): TimeRange[] {
  const missing: TimeRange[] = []
  for (const key of keys) {
    let coveredUntil = range.start
    for (const point of points.get(key) ?? []) {
      if (point.value === null || point.coverageEnd <= coveredUntil || point.time >= range.end) continue
      if (point.time > coveredUntil) missing.push({ start: coveredUntil, end: Math.min(point.time, range.end) })
      coveredUntil = Math.max(coveredUntil, Math.min(point.coverageEnd, range.end))
    }
    if (coveredUntil < range.end) missing.push({ start: coveredUntil, end: range.end })
  }
  missing.sort((a, b) => a.start - b.start)
  const merged: TimeRange[] = []
  for (const gap of missing) {
    const last = merged.at(-1)
    if (last && gap.start <= last.end) last.end = Math.max(last.end, gap.end)
    else merged.push({ ...gap })
  }
  return merged
}

export function liveChannelKey(channel: LiveChannel) {
  return JSON.stringify([channel.number, channel.name, channel.unit])
}

function metadataKey(name: string, unit: string) {
  return JSON.stringify([name.trim().normalize('NFC'), unit.trim().normalize('NFC')])
}

export function observeArchiveClock(bytes: Uint8Array, archive: LprArchive, sentAt: number, receivedAt: number) {
  const header = readLprHeader(bytes)
  // Copy time is recorded to whole seconds before the server sends the response.
  const latency = receivedAt - sentAt
  const copyTime = header.copiedAtSeconds * 1000
  if (latency < 0 || latency > 3000 || header.deviceType !== 'R10(L/M)' || header.firmwareVersion !== 'v2.4.7' ||
      !header.serialNumber || !archive.blocks.some(supportsLprBlockIntervals)) return
  if (archive.blocks.some(block => block.endTimeMicroseconds > BigInt(copyTime + 1000) * 1000n)) return
  const seconds = Math.round((copyTime + 500 - sentAt - latency / 2) / 1000)
  return Math.abs(seconds) <= 15 * 3600 ? seconds : undefined
}

export function archiveClockTime(epoch: number, offsetSeconds: number) {
  return new Date(epoch + offsetSeconds * 1000).toISOString().slice(0, 19)
}

export function archiveClockProbes(now: number, browserOffsetMinutes: number): TimeRange[] {
  const utc = Math.floor(now / 1000) * 1000
  const ends = new Set([utc - browserOffsetMinutes * 60_000 - 60_000, utc - 60_000, utc - 15 * 3600_000])
  return [...ends].map(end => ({ start: end - 5000, end }))
}

export function archivedReadings(
  archive: LprArchive, channels: LiveChannel[], range: TimeRange, offsetSeconds: number,
  requestedChannels?: readonly LiveChannel[],
) {
  const liveByMetadata = new Map<string, LiveChannel | null>()
  for (const channel of channels) {
    const key = metadataKey(channel.name, channel.unit)
    liveByMetadata.set(key, liveByMetadata.has(key) ? null : channel)
  }
  // Distinct archive IDs with identical metadata are ambiguous too.
  const archiveIds = new Map<string, Set<number>>()
  for (const block of archive.blocks) {
    const key = metadataKey(block.channelName, block.unit)
    const ids = archiveIds.get(key) ?? new Set<number>()
    ids.add(block.channelId)
    archiveIds.set(key, ids)
  }
  const selectedKeys = requestedChannels && new Set(requestedChannels.map(liveChannelKey))
  const points = new Map<string, ArchivedReading[]>()
  const scales = new Map<string, KnownPlotScale>()
  const matched = new Set<string>()
  const offsetMs = offsetSeconds * 1000
  const requestedStart = BigInt(range.start + offsetMs) * 1000n
  const requestedEnd = BigInt(range.end + offsetMs) * 1000n
  let complete = true
  for (const chain of archive.chains) {
    const chainMatches = new Set<string>()
    let intersects = false
    for (const block of chain) {
      if (block.endTimeMicroseconds <= requestedStart || block.startTimeMicroseconds >= requestedEnd) continue
      intersects = true
      const key = metadataKey(block.channelName, block.unit)
      const channel = liveByMetadata.get(key)
      if (!channel || archiveIds.get(key)?.size !== 1) continue
      chainMatches.add(channel.number)
      const series = liveChannelKey(channel)
      if (selectedKeys && !selectedKeys.has(series)) continue
      if (!supportsLprBlockIntervals(block)) continue
      if (block.scale) {
        const observedAt = Math.min(range.end, Number(block.endTimeMicroseconds) / 1000 - offsetMs)
        const previous = scales.get(series)
        if (!previous || observedAt > previous.observedAt) scales.set(series, { ...block.scale, observedAt })
      }
      const readings = points.get(series) ?? []
      for (const interval of readLprBlockIntervals(block)) {
        const start = Number(interval.startTimeMicroseconds) / 1000 - offsetMs
        const end = Number(interval.endTimeMicroseconds) / 1000 - offsetMs
        const time = Math.max(start, range.start)
        const coverageEnd = Math.min(end, range.end)
        if (time < coverageEnd) readings.push({ time, coverageEnd, value: interval.value, unit: channel.unit })
      }
      if (readings.length) points.set(series, readings)
    }
    if (intersects && chainMatches.size !== 1) complete = false
    for (const number of chainMatches) {
      if (matched.has(number)) complete = false
      matched.add(number)
    }
  }
  let fullyCovered = complete && points.size === matched.size
  let hasReadings = false
  for (const readings of points.values()) {
    readings.sort((a, b) => a.time - b.time)
    let coveredUntil = range.start
    for (const point of readings) {
      if (point.time < coveredUntil) throw new RangeError('Overlapping archive readings')
      if (point.time > coveredUntil || point.value === null) fullyCovered = false
      if (point.value !== null) hasReadings = true
      coveredUntil = point.coverageEnd
    }
    if (coveredUntil < range.end) fullyCovered = false
  }
  if (requestedChannels) {
    const selected = new Set(requestedChannels.map(liveChannelKey))
    for (const key of points.keys()) if (!selected.has(key)) points.delete(key)
    for (const key of scales.keys()) if (!selected.has(key)) scales.delete(key)
    fullyCovered = missingArchiveRanges(points, [...selected], range).length === 0
    hasReadings = [...points.values()].some(readings => readings.some(point => point.value !== null))
  }
  const coverage: BackfillCoverage = !hasReadings ? 'empty' : fullyCovered ? 'filled' : 'partial'
  return { points, scales, coverage, suggestedChannels: complete && matched.size ? [...matched] : undefined }
}

