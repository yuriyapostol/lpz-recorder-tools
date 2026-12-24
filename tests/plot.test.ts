import { describe, expect, it } from 'vitest'
import { formatArchiveSeconds, formatArchiveTime } from '../src/core/archives/archive-time'
import { orderedRange, plotExtrema } from '../src/core/channels/plot'

describe('channel statistics', () => {
  it('includes both selection endpoints in either drag direction, ignoring gaps and retaining first ties', () => {
    const points = [100, 3, null, -7, -7, 9, -50].map((value, time) => ({ time, value }))
    const expected = [{ minimum: points[3], maximum: points[5] }]
    expect(plotExtrema(points, orderedRange(5, 1))).toEqual(expected)
    expect(plotExtrema(points, orderedRange(1, 5))).toEqual(expected)
    expect(plotExtrema(points, orderedRange(2, 2))).toEqual([])
    expect(plotExtrema(points)).toEqual([{ minimum: points[6], maximum: points[0] }])
  })

  it('clips archive intervals to the left edge and separates incompatible units', () => {
    const points = [
      { time: 0, end: 10, value: 0, unit: 'kPa' },
      { time: 10, end: 20, value: 7, unit: 'kPa' },
      { time: 30, end: 40, value: 2, unit: 'bar' },
    ]
    const clipped = { ...points[1], time: 15 }
    expect(plotExtrema(points, { start: 15, end: 35 })).toEqual([
      { minimum: clipped, maximum: clipped },
      { minimum: points[2], maximum: points[2] },
    ])
    expect(plotExtrema(points, { start: 20, end: 29 })).toEqual([])
  })

  it('counts single-sample spikes between overview points', () => {
    const points = Array.from({ length: 9000 }, (_, time) => ({ time, value: time === 567 ? 100 : 0 }))
    expect(plotExtrema(points, { start: 560, end: 568 })[0].maximum).toBe(points[567])
  })
})

it('rounds archive timestamps for display only, including rollover at midnight', () => {
  expect(formatArchiveSeconds(86_399_499_999n)).toBe('1970-01-01 23:59:59')
  expect(formatArchiveSeconds(86_399_500_000n)).toBe('1970-01-02 00:00:00')
  expect(formatArchiveTime(86_399_500_001n)).toBe('1970-01-01 23:59:59.500001')
})
