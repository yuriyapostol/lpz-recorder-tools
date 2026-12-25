import { describe, expect, it } from 'vitest'
import { demoArchive } from '../src/api/adapters/demo-archive'
import { parseLprArchive, readLprHeader } from '../src/parsers/lpr'
import { indexLprChannel } from '../src/core/archives/lpr-channel'
import { archivedReadings, liveChannelKey } from '../src/core/channels/archive-backfill'
import { demoChannels, demoDevice, simulateReadings } from '../src/core/channels/demo'

const start = '2026-12-23T23:59:58'
const end = '2026-12-24T00:16:24'
const copiedAt = Date.UTC(2026, 11, 24, 0, 17)

describe('synthetic demo archives', () => {
  it('generates linked channels with their configured scales, matching live signals across midnight', async () => {
    const request = demoArchive(start, end, copiedAt)
    const blob = await request.read(new AbortController().signal)
    expect(request.name).toMatch(/^demo-.*\.lpr$/)
    expect(request.size).toBe(blob.size)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    expect(readLprHeader(bytes)).toMatchObject({ ...demoDevice, copiedAtSeconds: copiedAt / 1000 })
    const archive = parseLprArchive(bytes)
    const range = { start: Date.parse(start + 'Z'), end: Date.parse(end + 'Z') }
    const { scales } = archivedReadings(archive, demoChannels, range, 0)
    expect(archive.chains).toHaveLength(4)
    for (const [i, chain] of archive.chains.entries()) {
      const channel = demoChannels[i]
      expect(chain).toHaveLength(2)
      expect(chain[0].channelName).toBe(channel.name)
      expect(chain.map(block => block.scale)).toEqual([channel.scale, channel.scale])
      expect(scales.get(liveChannelKey(channel))).toEqual({ ...channel.scale, observedAt: range.end })
      const series = indexLprChannel(chain)
      expect(series.length).toBe(986)
      for (const index of [0, 984, 985]) {
        const time = Date.parse(start + 'Z') + index * 1000
        const expected = simulateReadings(demoChannels, time)[i]
        expect(series.at(index)).toMatchObject({
          startTimeMicroseconds: BigInt(time) * 1000n,
          endTimeMicroseconds: BigInt(time + 1000) * 1000n,
          value: Number(expected.value.replace(',', '.')), unit: expected.unit,
        })
      }
    }
  })

  it('streams the same bytes to disk and supports cancellation', async () => {
    const request = demoArchive(start, end, copiedAt)
    const controller = new AbortController()
    const parts: Uint8Array[] = []
    await request.write(async () => new WritableStream({ write(chunk) { parts.push(chunk) } }), controller.signal)
    const blob = await request.read(controller.signal)
    expect(parts).toHaveLength(9)
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(Uint8Array.from(parts.flatMap(part => [...part])))
    controller.abort()
    await expect(request.read(controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('rejects invalid periods and oversized previews', async () => {
    expect(() => demoArchive(end, start)).toThrow('invalidPeriod')
    const request = demoArchive(start, '2027-01-01T00:00', copiedAt)
    await expect(request.read(new AbortController().signal)).rejects.toMatchObject({ code: 'archiveTooLarge' })
  })
})
