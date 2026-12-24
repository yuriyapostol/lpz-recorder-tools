import { describe, expect, it } from 'vitest'
import { formatArchiveSeconds, formatArchiveTime } from '../src/core/archives/archive-time'
import { mergePlotScales, orderedRange, plotExtrema, plotScale } from '../src/core/channels/plot'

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

it('keeps the configured scale visible and includes readings outside it', () => {
  const configured = { minimum: 0, maximum: 20 }
  const points = plotExtrema([{ time: 0, value: 3 }, { time: 1, value: 9 }])
  expect(plotScale(points, configured)).toEqual(configured)
  expect(plotScale([], configured)).toEqual(configured)
  expect(plotScale(points)).toEqual({ minimum: 3, maximum: 9 })
  expect(plotScale(plotExtrema([{ time: 0, value: 25 }]), configured)).toEqual({ minimum: 0, maximum: 25 })
})

it('only replaces a cached channel scale with a newer observation', () => {
  const newest = { minimum: 0, maximum: 25, observedAt: 3000 }
  const initial = { flow: { minimum: 0, maximum: 20, observedAt: 2000 } }
  const older = { minimum: 0, maximum: 10, observedAt: 1000 }
  expect(mergePlotScales(initial, [['flow', older]])).toBe(initial)
  expect(mergePlotScales(initial, [['flow', newest], ['flow', older]])).toEqual({ flow: newest })
})
