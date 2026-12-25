import { describe, expect, it } from 'vitest'
import { formatArchiveSeconds, formatArchiveTime } from '../src/core/archives/archive-time'
import { mergePlotScales, orderedRange, plotExtrema, plotGridTimes, plotGridValues, plotScale } from '../src/core/channels/plot'
import { centeredPlotLabel, layoutMarkerLabels, layoutPlotTimeLabels, layoutPointerLabel } from '../src/core/channels/plot-marker-labels'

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

it('keeps the configured scale fixed even for readings outside it', () => {
  const configured = { minimum: 0, maximum: 20 }
  const points = plotExtrema([{ time: 0, value: 3 }, { time: 1, value: 9 }])
  expect(plotScale(points, configured)).toEqual(configured)
  expect(plotScale([], configured)).toEqual(configured)
  expect(plotScale(points)).toEqual({ minimum: 3, maximum: 9 })
  expect(plotScale(plotExtrema([{ time: 0, value: 25 }]), configured)).toEqual(configured)
})

it('uses whole grid values when they fit and rounded decimals for tight scales', () => {
  expect(plotGridValues({ minimum: 0, maximum: 6 })).toEqual([0, 1, 2, 3, 4, 5, 6])
  expect(plotGridValues({ minimum: 1, maximum: 5 })).toEqual([1, 2, 3, 4, 5])
  expect(plotGridValues({ minimum: 0.101, maximum: 0.103 })).toEqual([0.101, 0.1015, 0.102, 0.1025, 0.103])
})

it('aligns time grid lines to round times and uses fewer lines on narrow plots', () => {
  const range = { start: Date.UTC(2026, 11, 24, 23, 53), end: Date.UTC(2026, 11, 25, 0, 8) }
  const midnight = Date.UTC(2026, 11, 25)
  expect(plotGridTimes(range, 680)).toEqual([midnight - 300_000, midnight, midnight + 300_000])
  expect(plotGridTimes(range, 250)).toEqual([midnight])
  expect(plotGridTimes({ start: 0, end: 3000 }, 680)).toEqual([1000, 2000])
  expect(plotGridTimes({ start: 0, end: 0 }, 680)).toEqual([])
})

it('uses browser-local clock boundaries for monitoring grid lines', () => {
  const atHour = (hour: number) => new Date(2026, 11, 25, hour, 0).getTime()
  const range = { start: atHour(4) + 300_000, end: atHour(8) + 300_000 }
  expect(plotGridTimes(range, 680, true)).toEqual([5, 6, 7, 8].map(atHour))
})

it('keeps each side label next to its own marker and avoids collisions', () => {
  const bounds = { left: 0, right: 160 }
  expect(layoutMarkerLabels([{ center: 79, width: 70 }, { center: 93, width: 60 }], bounds)).toEqual([
    undefined, undefined,
  ])
  expect(layoutMarkerLabels([{ center: 70, width: 47 }, { center: 94, width: 47 }], bounds)).toEqual([
    { left: 10.5, right: 57.5 }, { left: 106.5, right: 153.5 },
  ])
})

it('keeps the cursor caption on the marker row whenever either side is clear', () => {
  const bounds = { left: 0, right: 320 }
  const markers = [{ center: 145, width: 47 }, { center: 169, width: 47 }]
  const labels = layoutMarkerLabels(markers, bounds)
  expect(layoutPointerLabel({ center: 73, width: 47 }, bounds, markers, labels)).toEqual({ left: 13.5, right: 60.5 })
  expect(layoutPointerLabel({ center: 157, width: 47 }, bounds, markers, labels)).toBeUndefined()
  expect(layoutPointerLabel({ center: 245, width: 47 }, bounds, markers, labels)).toEqual({ left: 257.5, right: 304.5 })
})

it('centers a label over its anchor and shifts it inside the plot at either edge', () => {
  const bounds = { left: 20, right: 180 }
  expect(centeredPlotLabel(100, 60, bounds)).toEqual({ left: 70, right: 130 })
  expect(centeredPlotLabel(32, 60, bounds)).toEqual({ left: 20, right: 80 })
  expect(centeredPlotLabel(168, 60, bounds)).toEqual({ left: 120, right: 180 })
  expect(centeredPlotLabel(168, 200, bounds)).toEqual(bounds)
})

describe('dates on the plot time axis', () => {
  const bounds = { left: 0, right: 800 }
  const measure = (text: string) => text.length * 6
  const tick = (time: number, date: string, timeText: string, center: number) =>
    ({ time, date, timeText, dateTimeText: `${date} ${timeText}`, center })

  it('fits the first dated caption and the last caption inside the plot edges', () => {
    const ticks = [tick(0, '24.12.2026', '12:00', 55), tick(1, '24.12.2026', '12:15', 397)]
    expect(layoutPlotTimeLabels(ticks, { left: 52, right: 400 }, measure).ticks).toEqual([
      { text: '24.12.2026 12:00', left: 52, right: 148 },
      { text: '12:15', left: 370, right: 400 },
    ])
    expect(layoutPlotTimeLabels(ticks.slice(0, 1), { left: 52, right: 110 }, measure).ticks).toEqual([
      { text: '24.12.2026 12:00', left: 52, right: 110 },
    ])
  })

  it('shows dates on both sides of midnight and avoids repeating the first date', () => {
    const ticks = [
      tick(0, '24.12.2026', '23:30', 100),
      tick(1, '24.12.2026', '23:45', 300),
      tick(2, '25.12.2026', '00:00', 500),
      tick(3, '25.12.2026', '00:15', 700),
    ]
    expect(layoutPlotTimeLabels(ticks, bounds, measure).ticks.map(tick => tick.text)).toEqual([
      '23:30', '24.12.2026 23:45', '25.12.2026 00:00', '00:15',
    ])
  })

  it('uses selection edges as the timestamps on either side of a date change', () => {
    const ticks = [tick(0, '24.12.2026', '23:45', 100), tick(3, '25.12.2026', '00:15', 700)]
    const selection = {
      start: tick(1, '24.12.2026', '23:59', 400), end: tick(2, '25.12.2026', '00:01', 400), center: 400,
    }
    const layout = layoutPlotTimeLabels(ticks, bounds, measure, selection)
    expect(layout.selection?.text).toBe('24.12.2026 23:59 — 25.12.2026 00:01')
    expect(layout.ticks.map(tick => tick.text)).toEqual(['23:45', '00:15'])
    expect(layout.dates).toEqual(new Set(['24.12.2026', '25.12.2026']))
  })

  it('puts the date on the selection only if the earlier tick is hidden', () => {
    const date = '24.12.2026'
    const initialTick = tick(0, date, '12:00', 100)
    const ticks = [initialTick, tick(3, date, '12:15', 700)]
    const selection = {
      start: tick(1, date, '12:05', 400), end: tick(2, date, '12:10', 400), center: 400,
    }
    const clear = layoutPlotTimeLabels(ticks, bounds, measure, selection)
    expect(clear.selection?.text).toBe('12:05 — 12:10')
    expect(clear.ticks.map(tick => tick.text)).toEqual(['24.12.2026 12:00', '12:15'])
    const covered = layoutPlotTimeLabels(ticks, bounds, measure, { ...selection, center: initialTick.center })
    expect(covered.selection?.text).toBe('24.12.2026 12:05 — 12:10')
    expect(covered.ticks.map(tick => tick.text)).toEqual(['12:15'])
  })

  it('reports only dates that survive caption collisions', () => {
    const ticks = [tick(0, '24.12.2026', '23:55', 150)]
    const selection = {
      start: tick(1, '25.12.2026', '00:01', 150), end: tick(2, '25.12.2026', '00:05', 150), center: 150,
    }
    const layout = layoutPlotTimeLabels(ticks, bounds, measure, selection)
    expect(layout.ticks).toEqual([])
    expect(layout.dates).toEqual(new Set(['25.12.2026']))
  })
})

it('only replaces a cached channel scale with a newer observation', () => {
  const newest = { minimum: 0, maximum: 25, observedAt: 3000 }
  const initial = { flow: { minimum: 0, maximum: 20, observedAt: 2000 } }
  const older = { minimum: 0, maximum: 10, observedAt: 1000 }
  expect(mergePlotScales(initial, [['flow', older]])).toBe(initial)
  expect(mergePlotScales(initial, [['flow', newest], ['flow', older]])).toEqual({ flow: newest })
})
