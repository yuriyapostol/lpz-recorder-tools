import { secondsPerDay } from './duration'
import type { LiveChannel } from './live-channel'
import { parseLiveValue, type PlotPoint, type PlotPoints } from './plot'

export const historyLimit = secondsPerDay + 1

interface Series {
  key: string
  channel: LiveChannel
  count: number
}

interface Sample {
  time: number
  breakBefore: boolean
  values: Map<Series, number | null>
}

export interface LiveHistoryView {
  length: number
  options: Series[]
  window(entry: Series, seconds?: number): PlotPoints
  points(entry: Series, seconds?: number): PlotPoint[]
}

export function createLiveHistory() {
  const samples: Sample[] = []
  const series = new Map<string, Series>()
  let next = 0

  function append(time: number, channels: LiveChannel[], breakBefore: boolean) {
    const values = new Map<Series, number | null>()
    for (const channel of channels) {
      const value = parseLiveValue(channel.value)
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

  // Read the circular buffer in place so each chart only retains its drawn points.
  function window(entry: Series, seconds?: number): PlotPoints {
    const end = next
    const latest = samples.at(end - 1)
    const start = latest && seconds !== undefined ? latest.time - seconds * 1000 : -Infinity
    let length = 0
    while (length < samples.length && samples.at(end - length - 1)!.time >= start) length++
    return {
      length,
      at(index) {
        if (index < 0 || index >= length) return
        const sample = samples.at(end - length + index)!
        return {
          time: sample.time, breakBefore: sample.breakBefore,
          value: sample.values.get(entry) ?? null, unit: entry.channel.unit,
        }
      },
    }
  }

  function points(entry: Series, seconds?: number) {
    const visible = window(entry, seconds)
    return Array.from({ length: visible.length }, (_, index) => visible.at(index)!)
  }

  function view(): LiveHistoryView {
    return { length: samples.length, options: Array.from(series.values()), window, points }
  }

  return { append, view }
}
