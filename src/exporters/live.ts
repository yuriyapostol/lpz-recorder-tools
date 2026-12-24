import type { LiveChannel } from '../core/channels/live-channel'
import type { PlotPoint, TimeRange } from '../core/channels/plot'
import { csvText } from './csv-text'

export function liveChannelFile(
  channel: Pick<LiveChannel, 'number' | 'name' | 'unit'>,
  points: readonly PlotPoint[],
  format: 'csv' | 'json',
  separator: ',' | ';',
  selection?: TimeRange,
) {
  const selected = selection ? points.filter(point => point.time >= selection.start && point.time <= selection.end) : points
  const rows = selected.map(({ time, value, breakBefore, source }) => {
    const timestamp = new Date(time).toISOString()
    return {
      received_at_utc: source === 'archive' ? null : timestamp,
      channel_number: channel.number,
      channel: channel.name,
      unit: channel.unit,
      value,
      break_before: !!breakBefore,
      ...(source === 'archive' ? { recorded_at_utc: timestamp } : {}),
    }
  })
  if (format === 'json') {
    return { blob: new Blob([JSON.stringify({ samples: rows })], { type: 'application/json' }), name: 'live-series.json' }
  }

  const includesArchive = rows.some(row => row.recorded_at_utc !== undefined)
  const columns = ['received_at_utc', 'channel_number', 'channel', 'unit', 'value', 'break_before']
  if (includesArchive) columns.push('recorded_at_utc')
  const header = columns.join(separator)
  const values = rows.map(row => [
    row.received_at_utc, csvText(row.channel_number), csvText(row.channel), csvText(row.unit),
    row.value ?? '', row.break_before ? 1 : 0,
    ...(includesArchive ? [row.recorded_at_utc ?? ''] : []),
  ].join(separator))
  const blob = new Blob(['\uFEFF', header, '\r\n', values.join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' })
  return { blob, name: 'live-series.csv' }
}
