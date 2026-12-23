export interface PlotPoint {
  time: number
  end?: number
  value: number | null
  unit?: string
  breakBefore?: boolean
}

export interface PlotPoints {
  readonly length: number
  at(index: number): PlotPoint | undefined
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
    let min = first, max = first, last = first
    const limit = Math.min(start + size, points.length)
    start++
    while (start < limit) {
      const point = points.at(start)!
      if (point.breakBefore || point.value === null || first.value === null) break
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
