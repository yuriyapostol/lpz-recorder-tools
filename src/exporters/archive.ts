import { formatArchiveTime } from '../core/archives/archive-time'
import { readLprBlockIntervals } from '../core/archives/lpr-intervals'
import type { TimeRange } from '../core/channels/plot'
import type { LprBlock } from '../parsers/lpr'
import { localUtcOffset } from '../core/archives/local-period'
import { csvText } from './csv-text'

export type ArchiveExportTime = 'recorder' | 'local' | 'both'
type ExportClock = { time: ArchiveExportTime; offset?: number }

function intervalTimes(start: bigint, end: bigint, clock?: ExportClock) {
  const times = clock?.offset !== undefined && clock.time === 'local'
    ? {} : { start: formatArchiveTime(start), end_exclusive: formatArchiveTime(end) }
  if (clock?.offset === undefined || clock.time === 'recorder') return times

  function localTimestamp(raw: bigint, offset: number) {
    const corrected = raw - BigInt(offset) * 1_000_000n
    const epoch = Math.floor(Number(corrected) / 1000)
    const zone = localUtcOffset(epoch)
    const local = corrected - BigInt(new Date(epoch).getTimezoneOffset()) * 60_000_000n
    return formatArchiveTime(local).replace(' ', 'T') + zone
  }
  return {
    ...times,
    start_local_estimated: localTimestamp(start, clock.offset),
    end_exclusive_local_estimated: localTimestamp(end, clock.offset),
  }
}

function archiveExportRange(selection?: TimeRange) {
  if (selection) return {
    start: BigInt(Math.round(selection.start * 1000)),
    end: BigInt(Math.round(selection.end * 1000)),
  }
}

function* exportIntervals(block: LprBlock, range: ReturnType<typeof archiveExportRange>) {
  if (!range) {
    yield* readLprBlockIntervals(block)
    return
  }
  if (range.end <= range.start || block.endTimeMicroseconds <= range.start || block.startTimeMicroseconds >= range.end) return
  for (const interval of readLprBlockIntervals(block)) {
    if (interval.endTimeMicroseconds <= range.start) continue
    if (interval.startTimeMicroseconds >= range.end) break
    yield {
      ...interval,
      startTimeMicroseconds: interval.startTimeMicroseconds < range.start ? range.start : interval.startTimeMicroseconds,
      endTimeMicroseconds: interval.endTimeMicroseconds > range.end ? range.end : interval.endTimeMicroseconds,
    }
  }
}

export function archiveChannelCsv(chain: readonly LprBlock[], separator: ',' | ';', selection?: TimeRange, clock?: ExportClock): Blob {
  const range = archiveExportRange(selection)
  const timeColumns = Object.keys(intervalTimes(0n, 0n, clock))
  const parts = [
    '\uFEFF' + [...timeColumns, 'channel_id', 'channel', 'unit', 'step_us', 'value', 'raw_word'].join(separator) + '\r\n',
  ]
  for (const block of chain) {
    const rows: string[] = []
    const name = csvText(block.channelName)
    const unit = csvText(block.unit)
    for (const interval of exportIntervals(block, range)) {
      rows.push([
        ...Object.values(intervalTimes(interval.startTimeMicroseconds, interval.endTimeMicroseconds, clock)),
        block.channelId, name, unit, block.stepMicroseconds,
        interval.value ?? '', interval.rawWord,
      ].join(separator))
    }
    if (rows.length) parts.push(rows.join('\r\n') + '\r\n')
  }
  return new Blob(parts, { type: 'text/csv;charset=utf-8' })
}

export function archiveChannelJson(chain: readonly LprBlock[], selection?: TimeRange, clock?: ExportClock): Blob {
  const range = archiveExportRange(selection)
  const parts = ['{"intervals":[']
  let prefix = ''
  for (const block of chain) {
    const rows: string[] = []
    for (const interval of exportIntervals(block, range)) {
      rows.push(JSON.stringify({
        ...intervalTimes(interval.startTimeMicroseconds, interval.endTimeMicroseconds, clock),
        channel_id: block.channelId,
        channel: block.channelName,
        unit: block.unit,
        step_us: block.stepMicroseconds,
        value: interval.value,
        raw_word: interval.rawWord,
      }))
    }
    if (rows.length) {
      parts.push(prefix + rows.join(','))
      prefix = ','
    }
  }
  parts.push(']}')
  return new Blob(parts, { type: 'application/json' })
}
