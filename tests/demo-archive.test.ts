import { describe, expect, it, vi } from 'vitest'
import demoJson from '../public/demo/json?raw'
import { demoArchive } from '../src/api/adapters/demo-archive'
import { parseLprArchive } from '../src/parsers/lpr'
import { indexLprChannel } from '../src/core/archives/lpr-channel'
import { simulateReadings } from '../src/core/channels/demo'
import { readLiveChannels } from '../src/api/adapters/lpz-live'

const origin = new URL('https://example.test/tools/demo/')
const start = '2026-12-23T23:59:58'
const end = '2026-12-24T00:16:24'
const fetcher = () => vi.fn<typeof fetch>(async () => new Response(demoJson))

describe('synthetic demo archives', () => {
  it('generates four linked channels matching live signals across midnight and a block boundary', async () => {
    const fetch = fetcher()
    const request = demoArchive(origin, start, end, fetch)
    const blob = await request.read(new AbortController().signal)
    expect(fetch).toHaveBeenCalledOnce()
    expect(String(fetch.mock.calls[0][0])).toBe('https://example.test/tools/demo/json')
    expect(request.name).toMatch(/^demo-.*\.lpr$/)
    const archive = parseLprArchive(new Uint8Array(await blob.arrayBuffer()))
    const channels = await readLiveChannels(origin, async () => JSON.parse(demoJson))
    expect(archive.chains).toHaveLength(4)
    for (const [i, chain] of archive.chains.entries()) {
      expect(chain).toHaveLength(2)
      expect(chain[0].channelName).toBe(channels[i].name)
      const series = indexLprChannel(chain)
      expect(series.length).toBe(986)
      for (const index of [0, 984, 985]) {
        const time = Date.parse(start + 'Z') + index * 1000
        const expected = simulateReadings(channels, time)[i]
        expect(series.at(index)).toMatchObject({
          startTimeMicroseconds: BigInt(time) * 1000n,
          endTimeMicroseconds: BigInt(time + 1000) * 1000n,
          value: Number(expected.value.replace(',', '.')), unit: expected.unit,
        })
      }
    }
  })

  it('streams the same bytes to disk and supports cancellation', async () => {
    const request = demoArchive(origin, start, end, fetcher())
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
    expect(() => demoArchive(origin, end, start)).toThrow('invalidPeriod')
    const request = demoArchive(origin, start, '2027-01-01T00:00', fetcher())
    await expect(request.read(new AbortController().signal)).rejects.toMatchObject({ code: 'archiveTooLarge' })
  })
})
