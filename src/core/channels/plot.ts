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
