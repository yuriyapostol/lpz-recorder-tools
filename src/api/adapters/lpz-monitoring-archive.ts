import { archiveClockProbes, archiveClockTime, observeArchiveClock } from '../../core/channels/archive-backfill'
import type { TimeRange } from '../../core/channels/plot'
import { parseLprArchive } from '../../parsers/lpr'
import { recorderArchive } from './lpz-archive'

export async function readMonitoringArchive(origin: URL, range: TimeRange, offset: number, signal: AbortSignal) {
  const request = recorderArchive(origin, archiveClockTime(range.start, offset), archiveClockTime(range.end, offset))
  const { blob, sentAt, receivedAt } = await request.readTimed(signal)
  const bytes = new Uint8Array(await blob.arrayBuffer())
  signal.throwIfAborted()
  const archive = parseLprArchive(bytes)
  return { archive, clock: observeArchiveClock(bytes, archive, sentAt, receivedAt) }
}

export async function probeRecorderClock(origin: URL, signal: AbortSignal) {
  const now = new Date()
  for (const range of archiveClockProbes(now.getTime(), now.getTimezoneOffset())) {
    try {
      const { clock } = await readMonitoringArchive(origin, range, 0, signal)
      if (clock !== undefined) return clock
    } catch {
      signal.throwIfAborted()
    }
  }
}
