import { describe, expect, it } from 'vitest'
import { archiveClockTime, archivedReadings, createBackfillQueue, observeArchiveClock } from '../src/core/channels/archive-backfill'
import { createLiveHistory } from '../src/core/channels/live-history'
import { readLprHeader, type LprBlock } from '../src/parsers/lpr'
import { liveChannelFile } from '../src/exporters/live'

const channel = { number: '3', name: 'Flow', unit: 'L', value: '9' }
const other = { number: '4', name: 'Other', unit: 'L', value: '0' }

function block(start: number, end: number, channelId = 256, name = 'Flow'): LprBlock {
  return {
    offset: 0, previousOffset: 0, nextOffset: 0, channelId, channelName: name, unit: 'L',
    stepMicroseconds: 1_000_000, startTimeMicroseconds: BigInt(start) * 1000n,
    endTimeMicroseconds: BigInt(end) * 1000n, wordAt152: 27, rawWordCount: 985,
    readRawWord: () => 4000,
  }
}

describe('archive backfill intervals', () => {
  it('requests one range, prioritizes recent work and retries canceled or failed jobs', () => {
    const queue = createBackfillQueue()
    queue.add(0, 600_000)
    const recent = queue.next(0, 0)!
    expect(recent).toMatchObject({ start: 0, end: 600_000 })
    queue.begin(recent)
    queue.add(50_000, 599_000)
    queue.finish(recent, 'canceled', 0)
    expect(queue.next(0, 0)).toBe(recent)
    queue.finish(recent, 'error', 100)
    expect(queue.nextDue(0)).toBe(20_100)
    queue.finish(recent, 'error', 20_100)
    expect(queue.nextDue(0)).toBe(80_100)
    queue.finish(recent, 'error', 80_100)
    expect(queue.summary(0)).toEqual({ loading: false, pending: false, received: false, unavailable: 1 })
    queue.add(200_000, 600_000)
    expect(queue.next(0, 100_000)).toBeUndefined()
  })

  it('converts the recorder clock and matches channel metadata without relying on IDs', () => {
    expect(archiveClockTime(0, 7234)).toBe('1970-01-01T02:00:34')
    const segment = { ...block(7_234_000, 7_237_000), scale: { minimum: 0, maximum: 20 } }
    const archive = { dataOffset: 0, chains: [[segment]], blocks: [segment] }
    const readings = archivedReadings(archive, [channel, other], { start: 1000, end: 2500 }, 7234)
    expect(readings.suggestedChannels).toEqual(['3'])
    expect([...readings.scales.values()]).toEqual([{ minimum: 0, maximum: 20, observedAt: 2500 }])
    expect([...readings.points.values()][0]).toMatchObject([
      { time: 1000, coverageEnd: 2000, value: 4 },
      { time: 2000, coverageEnd: 2500, value: 4 },
    ])
    const duplicate = block(7_234_000, 7_237_000, 257)
    const ambiguous = { dataOffset: 0, chains: [[segment], [duplicate]], blocks: [segment, duplicate] }
    const unmatched = archivedReadings(ambiguous, [channel], { start: 0, end: 3000 }, 7234)
    expect(unmatched.suggestedChannels).toBeUndefined()
    expect(unmatched.scales.size).toBe(0)
  })

  it('ignores hidden channels and their invalid data while retaining ambiguity protection', () => {
    const visible = block(0, 3000)
    const hidden = { ...block(0, 3000, 257, 'Other'), readRawWord: () => { throw new Error('Hidden data must not be decoded') } }
    const archive = { dataOffset: 0, chains: [[visible], [hidden]], blocks: [visible, hidden] }
    const result = archivedReadings(archive, [channel, other], { start: 0, end: 3000 }, 0, [channel])
    expect(result.coverage).toBe('filled')
    expect([...result.points.keys()]).toEqual([JSON.stringify(['3', 'Flow', 'L'])])
    const missing = archivedReadings(archive, [channel, other], { start: 0, end: 3000 }, 0, [
      { number: '5', name: 'Missing', unit: 'L', value: '0' },
    ])
    expect(missing.coverage).toBe('empty')
  })

  it.each(['partial', 'empty'] as const)('retries %s responses and clears obsolete gaps inside a surviving job', result => {
    const queue = createBackfillQueue()
    queue.add(0, 300_000)
    const job = queue.next(0, 0)!
    queue.begin(job)
    queue.finish(job, result, 0, [{ start: 0, end: 10_000 }])
    expect(queue.summary(0)).toMatchObject({ pending: true, unavailable: 0 })
    expect(queue.next(0, 19_999)).toBeUndefined()
    expect(queue.next(0, 20_000)).toBe(job)
    queue.finish(job, result, 20_000, [{ start: 0, end: 10_000 }])
    expect(queue.next(0, 79_999)).toBeUndefined()
    queue.finish(job, result, 80_000, [{ start: 0, end: 10_000 }])
    expect(queue.summary(0)).toMatchObject({ pending: false, unavailable: 1 })
    queue.prune(10_001)
    expect(queue.summary(10_001)).toMatchObject({ pending: false, unavailable: 0 })
    expect(job.start).toBe(11_000)
  })

  it('drops expired active jobs and clips future requests to the visible window', () => {
    const queue = createBackfillQueue()
    queue.add(0, 600_000)
    const recent = queue.next(0, 0)!
    queue.prune(350_001)
    expect(recent.start).toBe(351_000)
    queue.begin(recent)
    queue.prune(600_000)
    expect(queue.contains(recent)).toBe(false)
    queue.finish(recent, 'partial', 0)
    expect(queue.summary(600_000)).toEqual({ loading: false, pending: false, received: false, unavailable: 0 })
    expect(queue.nextDue(600_000)).toBe(Infinity)
  })

  it('merges retry responses without duplicate timestamps and plans only missing expanded channels', () => {
    const history = createLiveHistory()
    history.append(10_000, [channel, other], true)
    function add(start: number, end: number) {
      const segment = block(start, end)
      const archive = { dataOffset: 0, chains: [[segment]], blocks: [segment] }
      history.addArchive(archivedReadings(archive, [channel, other], { start, end }, 0, [channel]).points, 0)
    }
    add(0, 4000)
    add(2000, 8000)
    add(1000, 3000)
    expect(history.missingArchive({ start: 0, end: 10_000 }, [channel])).toEqual([{ start: 8000, end: 10_000 }])
    expect(history.missingArchive({ start: 0, end: 10_000 }, [channel, other])).toEqual([{ start: 0, end: 10_000 }])
    expect(history.missingArchive({ start: 0, end: 10_000 }, [])).toEqual([])
    const view = history.view()
    expect(view.points(view.options[0]).map(point => point.time)).toEqual([0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 10_000])
    history.append(11_000, [channel, other], false)
    history.append(12_000, [channel, other], false)
    expect(history.missingArchive({ start: 8000, end: 12_000 }, [channel])).toEqual([{ start: 8000, end: 10_000 }])
    expect(history.missingArchive({ start: 10_000, end: 12_000 }, [channel])).toEqual([])
    history.append(16_000, [channel, other], true)
    expect(history.missingArchive({ start: 10_000, end: 16_000 }, [channel])).toEqual([{ start: 12_001, end: 16_000 }])
  })

  it('reads recorder metadata and rejects a stale or slow clock observation', () => {
    const bytes = new Uint8Array(12288)
    const view = new DataView(bytes.buffer)
    view.setUint32(0, 0x4c505a50)
    view.setUint32(8, 7234, true)
    view.setUint32(12, bytes.length, true)
    const text = new TextEncoder()
    bytes.set(text.encode('R10(L/M)'), 32)
    bytes.set(text.encode('ABC123'), 64)
    bytes.set(text.encode('01/02/2020'), 96)
    bytes.set(text.encode('v2.4.7'), 128)
    bytes.set(text.encode('Test recorder'), 160)
    expect(readLprHeader(bytes)).toEqual({
      dataOffset: 12288, copiedAtSeconds: 7234, deviceType: 'R10(L/M)', serialNumber: 'ABC123',
      manufacturedOn: '01/02/2020', firmwareVersion: 'v2.4.7', deviceName: 'Test recorder',
    })
    const segment = block(7_200_000, 7_203_000)
    const archive = { dataOffset: 12288, chains: [[segment]], blocks: [segment] }
    expect(observeArchiveClock(bytes, archive, 430, 510)).toBe(7234)
    expect(observeArchiveClock(bytes, archive, 430, 3600)).toBeUndefined()
    expect(observeArchiveClock(bytes, archive, 86400000, 86400100)).toBeUndefined()
    bytes.set(text.encode('v2.4.6'), 128)
    expect(observeArchiveClock(bytes, archive, 430, 510)).toBeUndefined()
  })

  it('inserts archive samples before the first live point and inside gaps without joining missing periods', async () => {
    const history = createLiveHistory()
    history.append(2250, [channel, other], true)
    history.append(8250, [channel, other], true)
    expect(history.interruptions(0)).toEqual([{ start: 0, end: 2250 }, { start: 2251, end: 8250 }])
    for (const [start, end] of [[0, 2000], [3000, 5000], [7000, 8000]]) {
      const segment = block(start, end)
      const archive = { dataOffset: 0, chains: [[segment]], blocks: [segment] }
      history.addArchive(archivedReadings(archive, [channel, other], { start, end }, 0).points, 0)
    }
    const view = history.view()
    expect(view.points(view.options[0]).map(point => [point.time, point.value, point.breakBefore])).toEqual([
      [0, 4, true], [1000, 4, false], [2250, 9, false], [3000, 4, false],
      [4000, 4, false], [7000, 4, true], [8250, 9, false],
    ])
    expect(view.points(view.options[1]).map(point => [point.time, point.breakBefore])).toEqual([[2250, true], [8250, true]])
    const exported = liveChannelFile(channel, view.points(view.options[0]), 'json', ',')
    const { samples } = JSON.parse(await exported.blob.text())
    expect(samples[0]).toMatchObject({ received_at_utc: null, recorded_at_utc: '1970-01-01T00:00:00.000Z' })
    expect(samples[2].received_at_utc).toBe('1970-01-01T00:00:02.250Z')
    expect(samples[2]).not.toHaveProperty('recorded_at_utc')
    const csv = await liveChannelFile(channel, view.points(view.options[0]), 'csv', ',').blob.text()
    expect(csv).toContain('break_before,recorded_at_utc')
    expect(csv).toContain(',"3","Flow","L",4,1,1970-01-01T00:00:00.000Z')
  })

  it('keeps chronological order when a resumed archive request overlaps earlier live readings', () => {
    const history = createLiveHistory()
    history.append(2250, [channel], true)
    history.append(3250, [channel], false)
    history.append(90_250, [channel], true)
    const segment = block(0, 90_000)
    const archive = { dataOffset: 0, chains: [[segment]], blocks: [segment] }
    history.addArchive(archivedReadings(archive, [channel], { start: 0, end: 90_000 }, 0).points, 0)

    const view = history.view()
    const points = view.points(view.options[0])
    expect(points.map(point => point.time)).toEqual([...points].map(point => point.time).sort((a, b) => a - b))
    expect(points.filter(point => point.source !== 'archive').map(point => point.time)).toEqual([2250, 3250, 90_250])
    expect(points.map(point => point.time)).not.toContain(3000)
    expect(points.at(-2)).toMatchObject({ time: 89_000, source: 'archive' })
    expect(points.at(-1)).toMatchObject({ time: 90_250, breakBefore: false })
  })
})

