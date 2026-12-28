import { secondsPerDay } from './duration'
import { liveChannelKey, missingArchiveRanges, type ArchivedReading } from './archive-backfill'
import type { LiveChannel } from './live-channel'
import { parseLiveValue, type PlotPoint, type PlotPoints, type TimeRange } from './plot'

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
  const archive = new Map<string, ArchivedReading[][]>()
  let next = 0

  function append(time: number, channels: LiveChannel[], breakBefore: boolean) {
    const values = new Map<Series, number | null>()
    for (const channel of channels) {
      const value = parseLiveValue(channel.value)
      const key = liveChannelKey(channel)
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
  function liveWindow(entry: Series, start: number): PlotPoints & { sampleAt(index: number): Sample } {
    const end = next
    let length = 0
    while (length < samples.length && samples.at(end - length - 1)!.time >= start) length++
    const sampleAt = (index: number) => samples.at(end - length + index)!
    return {
      length,
      sampleAt,
      at(index) {
        if (index < 0 || index >= length) return
        const sample = sampleAt(index)
        return {
          time: sample.time, breakBefore: sample.breakBefore,
          value: sample.values.get(entry) ?? null, unit: entry.channel.unit,
        }
      },
    }
  }

  function addArchive(points: Map<string, ArchivedReading[]>, keepFrom: number) {
    for (const [key, readings] of points) {
      const segments = archive.get(key) ?? []
      // Retry responses replace overlapping intervals; retain earlier data outside the response.
      const previous = segments.flat()
      const merged: ArchivedReading[] = []
      let index = 0
      let current = previous[index]
      for (const point of readings) {
        while (current && current.coverageEnd <= point.time) {
          merged.push(current)
          current = previous[++index]
        }
        if (current && current.time < point.time) merged.push({ ...current, coverageEnd: point.time })
        while (current && current.coverageEnd <= point.coverageEnd) current = previous[++index]
        if (current && current.time < point.coverageEnd) current = { ...current, time: point.coverageEnd }
        merged.push(point)
      }
      if (current) merged.push(current, ...previous.slice(index + 1))
      segments.length = 0
      for (const point of merged) {
        const tail = segments.at(-1)
        if (tail && tail.at(-1)!.coverageEnd >= point.time) tail.push(point)
        else segments.push([point])
      }
      archive.set(key, segments)
    }
    pruneArchive(keepFrom)
  }

  function pruneArchive(before: number) {
    for (const [key, segments] of archive) {
      const remaining = segments.filter(segment => segment.at(-1)!.coverageEnd > before)
      if (remaining.length) archive.set(key, remaining)
      else archive.delete(key)
    }
  }

  function window(entry: Series, seconds?: number): PlotPoints {
    const latest = samples.at(next - 1)
    const start = latest && seconds !== undefined ? latest.time - seconds * 1000 : -Infinity
    const live = liveWindow(entry, start)
    const segments = archive.get(entry.key) ?? []
    if (!latest || !segments.length) return live
    const archiveStart = Math.max(start, latest.time - secondsPerDay * 1000)
    const pieces: { source: PlotPoints; from: number; start: number; end: number; archived: boolean }[] = []
    let length = 0
    let liveIndex = 0
    function add(source: PlotPoints, from: number, to: number, archived = false) {
      if (from >= to) return
      const start = length
      length += to - from
      pieces.push({ source, from, start, end: length, archived })
    }
    function addArchive(fromTime: number, toTime: number) {
      if (fromTime >= toTime) return
      const first = lowerBound(segments.length, index => segments[index].at(-1)!.time >= fromTime)
      for (let index = first; index < segments.length; index++) {
        const segment = segments[index]
        if (segment[0].time >= toTime) break
        const from = lowerBound(segment.length, offset => segment[offset].time >= fromTime)
        const to = lowerBound(segment.length, offset => segment[offset].time >= toTime)
        add(segment, from, to, true)
      }
    }
    // A fetched range may cover both a gap and readings already received live.
    // Insert archive readings only before each continuous run of live samples.
    for (let index = 0; index < live.length; index++) {
      const sample = live.sampleAt(index)
      if (index > 0 && !sample.breakBefore) continue
      add(live, liveIndex, index)
      const from = index === 0 ? archiveStart : Math.max(archiveStart, live.sampleAt(index - 1).time + 1)
      addArchive(from, sample.time)
      liveIndex = index
    }
    add(live, liveIndex, live.length)

    function at(index: number): PlotPoint | undefined {
      if (index < 0 || index >= length) return
      const pieceIndex = lowerBound(pieces.length, i => pieces[i].end > index)
      const piece = pieces[pieceIndex]
      const previous = pieces[pieceIndex - 1]
      const offset = index - piece.start
      const position = piece.from + offset
      const current = piece.source.at(position)!
      const precedingPiece = offset > 0 ? piece : previous
      const preceding = offset > 0 ? piece.source.at(position - 1)
        : previous?.source.at(previous.from + previous.end - previous.start - 1)
      if (piece.archived) {
        const { coverageEnd: _end, ...point } = current as ArchivedReading
        return { ...point, source: 'archive', breakBefore: !preceding || (precedingPiece?.archived
          ? (preceding as ArchivedReading).coverageEnd < point.time
          : point.time - preceding.time > 1000) }
      }
      if (offset === 0 && precedingPiece?.archived) {
        const archived = preceding as ArchivedReading
        return { ...current, breakBefore: archived.value === null || current.time - archived.coverageEnd >= 1000 }
      }
      return current
    }
    return { length, at }
  }

  function points(entry: Series, seconds?: number) {
    const visible = window(entry, seconds)
    return Array.from({ length: visible.length }, (_, index) => visible.at(index)!)
  }

  function view(): LiveHistoryView {
    return { length: samples.length, options: Array.from(series.values()), window, points }
  }

  function interruptions(from: number) {
    const oldest = next - samples.length
    const gaps: { start: number; end: number }[] = []
    const first = samples.at(oldest)
    if (first && from < first.time) gaps.push({ start: from, end: first.time })
    for (let index = oldest + 1; index < next; index++) {
      const sample = samples.at(index)!
      const previous = samples.at(index - 1)!
      if (sample.breakBefore && sample.time > from) {
        gaps.push({ start: Math.max(from, previous.time + 1), end: sample.time })
      }
    }
    return gaps
  }

  function missingArchive(range: TimeRange, channels: readonly LiveChannel[]) {
    if (!channels.length) return []
    const gaps = interruptions(range.start).filter(gap => gap.start < range.end)
    if (!gaps.length) return []
    const keys = channels.map(liveChannelKey)
    const readings = new Map(keys.map(key => [key, archive.get(key)?.flat() ?? []]))
    return gaps.flatMap(gap => missingArchiveRanges(readings, keys,
      { start: gap.start, end: Math.min(gap.end, range.end) }))
  }

  return { append, view, addArchive, pruneArchive, interruptions, missingArchive, clearArchive: () => archive.clear() }
}

function lowerBound(length: number, matches: (index: number) => boolean) {
  let low = 0
  let high = length
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (matches(mid)) high = mid
    else low = mid + 1
  }
  return low
}

