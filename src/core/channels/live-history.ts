import type { LiveChannel } from './live-channel'
import { parseLiveValue, type PlotPoint } from './plot'

export const periodsInMinutes = [1440, 300, 60, 15, 5, 2, 1] as const
export const historyLimit = periodsInMinutes[0] * 60 + 1

interface Series {
  key: string
  channel: LiveChannel
  count: number
}

interface Sample {
  time: number
  breakBefore: boolean
  values: Map<Series, number>
}

export interface LiveHistoryView {
  length: number
  options: Series[]
  points(entry: Series, minutes?: number): PlotPoint[]
}

export function createLiveHistory() {
  const samples: Sample[] = []
  const series = new Map<string, Series>()
  let next = 0

  function append(time: number, channels: LiveChannel[], breakBefore: boolean) {
    const values = new Map<Series, number>()
    for (const channel of channels) {
      const value = parseLiveValue(channel.value)
      if (value === null) continue
      const key = JSON.stringify([channel.number, channel.name, channel.unit])
      let entry = series.get(key)
      if (!entry) {
        entry = { key, channel, count: 0 }
        series.set(key, entry)
      }
      if (values.has(entry)) continue
      entry.count++
      values.set(entry, value)
    }
    const expired = samples[next]
    if (expired) {
      for (const entry of expired.values.keys()) {
        if (--entry.count === 0) series.delete(entry.key)
      }
    }
    samples[next] = { time, breakBefore, values }
    next = (next + 1) % historyLimit
  }

  function points(entry: Series, minutes?: number) {
    const result: PlotPoint[] = []
    const latest = samples.at(next - 1)
    if (!latest) return result
    const start = minutes === undefined ? -Infinity : latest.time - minutes * 60_000
    for (let i = 1; i <= samples.length; i++) {
      const sample = samples[(next - i + historyLimit) % historyLimit]
      if (sample.time < start) break
      result.push({
        time: sample.time, breakBefore: sample.breakBefore,
        value: sample.values.get(entry) ?? null, unit: entry.channel.unit,
      })
    }
    return result.reverse()
  }

  function view(): LiveHistoryView {
    return { length: samples.length, options: Array.from(series.values()), points }
  }

  return { append, view }
}
