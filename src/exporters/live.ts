import type { LiveChannel } from '../core/channels/live-channel'
import type { PlotPoint } from '../core/channels/plot'
import { csvText } from './csv-text'

export function liveChannelFile(
  channel: Pick<LiveChannel, 'number' | 'name' | 'unit'>,
  points: readonly PlotPoint[],
  format: 'csv' | 'json',
  separator: ',' | ';',
) {
  const rows = points.map(({ time, value, breakBefore }) => ({
    received_at_utc: new Date(time).toISOString(),
    channel_number: channel.number,
    channel: channel.name,
    unit: channel.unit,
    value,
    break_before: !!breakBefore,
  }))
  if (format === 'json') {
    return { blob: new Blob([JSON.stringify({ samples: rows })], { type: 'application/json' }), name: 'live-series.json' }
  }

  const header = ['received_at_utc', 'channel_number', 'channel', 'unit', 'value', 'break_before'].join(separator)
  const values = rows.map(row => [
    row.received_at_utc, csvText(row.channel_number), csvText(row.channel), csvText(row.unit),
    row.value ?? '', row.break_before ? 1 : 0,
  ].join(separator))
  const blob = new Blob(['\uFEFF', header, '\r\n', values.join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' })
  return { blob, name: 'live-series.csv' }
}
