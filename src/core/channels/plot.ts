export interface PlotPoint {
  time: number
  end?: number
  value: number | null
  unit?: string
  breakBefore?: boolean
  source?: 'archive'
}

export interface PlotPoints {
  readonly length: number
  at(index: number): PlotPoint | undefined
}

export interface PlotScale {
  minimum: number
  maximum: number
}

export interface KnownPlotScale extends PlotScale {
  observedAt: number
}

export function mergePlotScales(
  current: Record<string, KnownPlotScale>, incoming: Iterable<[string, KnownPlotScale]>,
) {
  const changes = new Map<string, KnownPlotScale>()
  for (const [key, scale] of incoming) {
    const previous = changes.get(key) ?? (Object.hasOwn(current, key) ? current[key] : undefined)
    if (!previous || scale.observedAt > previous.observedAt) changes.set(key, scale)
  }
  return changes.size ? { ...current, ...Object.fromEntries(changes) } : current
}

export function plotScale(
  extrema: ReturnType<typeof plotExtrema>, configured?: PlotScale,
): PlotScale | undefined {
  if (configured) return configured
  let minimum = Infinity
  let maximum = -Infinity
  for (const group of extrema) {
    minimum = Math.min(minimum, group.minimum.value!)
    maximum = Math.max(maximum, group.maximum.value!)
  }
  if (minimum === Infinity) return
  if (minimum === maximum) {
    const margin = Math.max(0.001, Math.abs(minimum) * 0.05)
    minimum -= margin
    maximum += margin
  }
  return { minimum, maximum }
}

export function plotGridValues({ minimum, maximum }: PlotScale) {
  const idealStep = (maximum - minimum) / 5
  const magnitude = 10 ** Math.floor(Math.log10(idealStep))
  if (!Number.isFinite(magnitude) || !magnitude) return [minimum, maximum]
  const factor = idealStep / magnitude
  const factors = magnitude < 1 ? [1, 2, 2.5, 5, 10] : [1, 2, 5, 10]
  const closest = factors.reduce((best, value) => Math.abs(value - factor) < Math.abs(best - factor) ? value : best)
  const rounded = closest * magnitude
  const integersFit = Math.floor(maximum) - Math.ceil(minimum) >= 2
  const step = integersFit ? Math.max(1, rounded) : rounded
  const first = Math.ceil(minimum / step - 1e-9)
  const last = Math.floor(maximum / step + 1e-9)
  if (last < first || last - first > 10 || !Number.isSafeInteger(first) || !Number.isSafeInteger(last)) {
    return [minimum, maximum]
  }
  return Array.from({ length: last - first + 1 }, (_, index) => Number(((first + index) * step).toPrecision(15)))
}

export function parseLiveValue(value: string): number | null {
  const text = value.trim()
  if (!/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(text)) return null
  const number = Number(text.replace(',', '.'))
  return Number.isFinite(number) ? number : null
}

// Keep line endpoints and extrema in time order, splitting buckets at gaps.
export function reduceLivePoints(points: PlotPoints, buckets = 1000) {
  const result: PlotPoint[] = []
  const size = Math.ceil(points.length / buckets)
  for (let start = 0; start < points.length;) {
    const first = points.at(start)!
    if (first.value === null) {
      if (result.at(-1)?.value !== null) result.push(first)
      start++
      continue
    }
    let min = first, max = first, last = first
    const limit = Math.min(start + size, points.length)
    start++
    while (start < limit) {
      const point = points.at(start)!
      if (point.breakBefore || point.value === null) break
      if (point.value < min.value!) min = point
      if (point.value > max.value!) max = point
      last = point
      start++
    }
    result.push(first)
    if (min.time > max.time) [min, max] = [max, min]
    if (min !== first && min !== last) result.push(min)
    if (max !== min && max !== first && max !== last) result.push(max)
    if (last !== first) result.push(last)
  }
  return result
}

export interface TimeRange {
  start: number
  end: number
}

const timeGridSteps = [
  1, 2, 5, 10, 15, 30, // seconds
  60, 120, 300, 600, 900, 1800, // minutes
  3600, 7200, 10800, 14400, 21600, 28800, 43200, 86400, // hours
  172800, 432000, 864000, 1728000, 4320000, 8640000, // days
].map(seconds => seconds * 1000)
const dayMs = 86_400_000

export function plotGridTimes({ start, end }: TimeRange, width: number, localClock = false) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return []
  const offset = (time: number) => localClock ? new Date(time).getTimezoneOffset() * 60_000 : 0
  const target = Math.max(1, Math.min(5, Math.floor(width / 110)))
  const idealStep = (end - start) / target
  const step = timeGridSteps.find(step => step >= idealStep) ?? dayMs * 10 ** Math.ceil(Math.log10(idealStep / dayMs))
  const ticks: number[] = []
  for (let base = Math.floor(start / step) * step; base < end; base += step) {
    // Check both offsets when a step spans a change of the local clock.
    const offsets = new Set([offset(Math.max(base, start)), offset(Math.min(base + step - 1, end))])
    for (const zoneOffset of offsets) {
      const time = base + ((zoneOffset % step) + step) % step
      if (time > start && time < end && offset(time) === zoneOffset) ticks.push(time)
    }
  }
  return ticks.sort((a, b) => a - b)
}

export function orderedRange(a: number, b: number): TimeRange {
  return { start: Math.min(a, b), end: Math.max(a, b) }
}

// Compare only measurements with the same unit, retaining the first occurrence of ties.
export function plotExtrema(points: PlotPoints, range?: TimeRange) {
  const groups = new Map<string, { minimum: PlotPoint; maximum: PlotPoint }>()
  let first = 0
  if (range) {
    let high = points.length
    while (first < high) {
      const mid = Math.floor((first + high) / 2)
      const point = points.at(mid)!
      if (point.end === undefined ? point.time < range.start : point.end <= range.start) first = mid + 1
      else high = mid
    }
  }
  for (let i = first; i < points.length; i++) {
    let point = points.at(i)
    if (!point) continue
    if (range && point.time > range.end) break
    if (range && point.time < range.start) point = { ...point, time: range.start }
    if (point.value === null) continue
    const unit = point.unit ?? ''
    const group = groups.get(unit)
    if (!group) groups.set(unit, { minimum: point, maximum: point })
    else {
      if (point.value < group.minimum.value!) group.minimum = point
      if (point.value > group.maximum.value!) group.maximum = point
    }
  }
  return Array.from(groups.values())
}
