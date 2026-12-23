import { formatArchiveTime } from '../core/archives/archive-time'
import { readLprBlockIntervals } from '../core/archives/lpr-intervals'
import type { LprBlock } from '../parsers/lpr'
import { csvText } from './csv-text'

export function archiveChannelCsv(chain: readonly LprBlock[], separator: ',' | ';'): Blob {
  const parts = [
    '\uFEFF' + ['start', 'end_exclusive', 'channel_id', 'channel', 'unit', 'step_us', 'value', 'raw_word'].join(separator) + '\r\n',
  ]
  for (const block of chain) {
    const rows: string[] = []
    const name = csvText(block.channelName)
    const unit = csvText(block.unit)
    for (const interval of readLprBlockIntervals(block)) {
      rows.push([
        formatArchiveTime(interval.startTimeMicroseconds),
        formatArchiveTime(interval.endTimeMicroseconds),
        block.channelId, name, unit, block.stepMicroseconds,
        interval.value ?? '', interval.rawWord,
      ].join(separator))
    }
    if (rows.length) parts.push(rows.join('\r\n') + '\r\n')
  }
  return new Blob(parts, { type: 'text/csv;charset=utf-8' })
}

export function archiveChannelJson(chain: readonly LprBlock[]): Blob {
  const parts = ['{"intervals":[']
  let prefix = ''
  for (const block of chain) {
    const rows: string[] = []
    for (const interval of readLprBlockIntervals(block)) {
      rows.push(JSON.stringify({
        start: formatArchiveTime(interval.startTimeMicroseconds),
        end_exclusive: formatArchiveTime(interval.endTimeMicroseconds),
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
