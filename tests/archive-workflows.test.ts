import { manualArchiveClockOffset } from '../src/core/archives/archive-time'
import { archiveRequestTimeFromName, receivedArchiveName } from '../src/core/archives/archive-name'
import { describe, expect, it, vi } from 'vitest'
import { archiveRequest, archiveSizeLimit, createReadArchive, createWriteArchive } from '../src/api/adapters/lpz-archive'
import { parseRecorderAddress } from '../src/api/recorder-address'
import { parseLiveValue } from '../src/core/channels/plot'
import { localArchivePeriod, localArchivePreset, localDateTime } from '../src/core/archives/local-period'
import { archiveChannelCsv, archiveChannelJson } from '../src/exporters/archive'
import { liveChannelFile } from '../src/exporters/live'
import type { LprBlock } from '../src/parsers/lpr'

describe('archive request', () => {
  const origin = new URL('http://recorder.test:8080')
  const start = '2024-02-29T15:00'
  const end = '2024-02-29T15:05:00'

  it.each(['', '/recorders/one'])('requests exactly the selected period under the recorder base %j', async (path) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('LPZP'))
    const base = parseRecorderAddress(`http://recorder.test:8080${path}`)
    const archive = await createReadArchive(fetcher)(base, start, end)
    expect(fetcher).toHaveBeenCalledOnce()
    const [url, options] = fetcher.mock.calls[0]
    expect(String(url)).toBe(`http://recorder.test:8080${path}/archive+choose_2024-02-29T15:00:00_2024-02-29T15:05:00`)
    expect(options).toMatchObject({ method: 'GET', mode: 'cors', credentials: 'omit', redirect: 'error' })
    expect(await archive.blob.text()).toBe('LPZP')
  })

  it('accepts longer periods and rejects invalid dates before making a request', async () => {
    const fetcher = vi.fn<typeof fetch>()
    const read = createReadArchive(fetcher)
    expect(archiveRequest(origin, start, '2024-03-01T00:00').url.pathname)
      .toBe('/archive+choose_2024-02-29T15:00:00_2024-03-01T00:00:00')
    await expect(read(origin, start, start)).rejects.toMatchObject({ code: 'invalidPeriod' })
    await expect(read(origin, '2024-02-30T23:59', '2024-03-01T00:00')).rejects.toMatchObject({ code: 'invalidPeriod' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('enforces the actual size limit without relying on Content-Length', async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(archiveSizeLimit + 1))
        controller.close()
      },
    })
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(body))
    await expect(createReadArchive(fetcher)(origin, start, end)).rejects.toMatchObject({ code: 'archiveTooLarge' })
  })

  it('writes an archive beyond the preview limit to disk without bundling the body', async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([0x4c, 0x50]))
        controller.enqueue(new Uint8Array([0x5a, 0x50, 7]))
        controller.enqueue(new Uint8Array(archiveSizeLimit))
        controller.close()
      },
    })
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(body))
    const { url } = archiveRequest(origin, start, '2024-03-01T00:00')
    const chunks: Uint8Array[] = []
    const close = vi.fn()
    await createWriteArchive(fetcher)(url, async () => new WritableStream({
      write(chunk) { chunks.push(chunk) },
      close,
    }))
    expect(chunks.map(chunk => chunk.length)).toEqual([4, 1, archiveSizeLimit])
    expect(chunks[0]).toEqual(new Uint8Array([0x4c, 0x50, 0x5a, 0x50]))
    expect(close).toHaveBeenCalledOnce()
  })

  it('aborts the output stream if the response is not LPR', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('<html>'))
    const abort = vi.fn()
    const write = vi.fn()
    const { url } = archiveRequest(origin, start, end)
    await expect(createWriteArchive(fetcher)(url, async () => new WritableStream({ write, abort })))
      .rejects.toMatchObject({ code: 'invalidResponse' })
    expect(write).not.toHaveBeenCalled()
    expect(abort).toHaveBeenCalledOnce()
  })
})

it('interprets archive form values in the browser timezone and resolves yesterday by local midnight', () => {
  const start = new Date(2026, 2, 29, 0).getTime()
  const end = new Date(2026, 2, 30, 0).getTime()
  const now = new Date(2026, 2, 30, 12).getTime()
  expect(localDateTime(start)).toBe('2026-03-29T00:00:00')
  expect(localArchivePeriod('2026-03-29T00:00', '2026-03-30T00:00:00')).toEqual({ start, end })
  expect(localArchivePreset(now, null)).toEqual({ start, end })
  expect(localArchivePreset(now, 86_400)).toEqual({ start: now - 86_400_000, end: now })
  const recorderMidnight = Date.UTC(2026, 2, 30)
  expect(localArchivePreset(recorderMidnight + 1000, null, true)).toEqual({
    start: Date.UTC(2026, 2, 29), end: recorderMidnight,
  })
  expect(localArchivePeriod('2026-02-30T00:00:00', '2026-03-01T00:00:00')).toBeUndefined()
  expect(localArchivePeriod('2026-03-30T00:00:00', '2026-03-29T00:00:00')).toBeUndefined()
})

it('places a manually corrected recorder time on the local timeline', () => {
  const recorderStart = Date.UTC(2026, 11, 28, 14, 30, 5)
  const offset = manualArchiveClockOffset(recorderStart, -7200)
  expect(localDateTime(recorderStart - offset * 1000)).toBe('2026-12-28T12:30:05')
})

it('round-trips the retrieval timestamp from the suggested filename', () => {
  const startedAt = new Date(2026, 11, 28, 14, 30, 5).getTime()
  const name = receivedArchiveName(startedAt, { deviceType: 'R10(L/M)', serialNumber: 'TEST-1' })
  expect(name).toMatch(/^R10-L-M_TEST-1_request_2026-12-28_14-30-05[+-]\d{4}\.lpr$/)
  const timestamp = archiveRequestTimeFromName(name.replace('.lpr', ' (1).lpr'))
  expect(Date.parse(timestamp!.replace(' ', 'T'))).toBe(startedAt)
  expect(archiveRequestTimeFromName('archive-2026-12-28T14-30-05.lpr')).toBeUndefined()
})

it('keeps each archive interval and its metadata in CSV, with formula-safe labels', async () => {
  const base: LprBlock = {
    offset: 1, previousOffset: 0, nextOffset: 0, channelId: 7,
    channelName: '=fixture', unit: '%', stepMicroseconds: 1_000_000,
    startTimeMicroseconds: 0n, endTimeMicroseconds: 300_000n,
    wordAt152: 27, rawWordCount: 1, readRawWord: () => 1250,
  }
  const changed: LprBlock = {
    ...base, channelName: 'Level', unit: 'm',
    startTimeMicroseconds: 300_000n, endTimeMicroseconds: 1_000_000n,
  }
  const csv = await archiveChannelCsv([base, changed], ';').text()
  const [, first, second, end] = csv.split('\r\n')
  expect(first).toBe('1970-01-01 00:00:00.000;1970-01-01 00:00:00.300;7;"\'=fixture";"%";1000000;1.25;1250')
  expect(second).toBe('1970-01-01 00:00:00.300;1970-01-01 00:00:01.000;7;"Level";"m";1000000;1.25;1250')
  expect(end).toBe('')
  const json = JSON.parse(await archiveChannelJson([base, changed]).text())
  expect(json.intervals).toMatchObject([
    { start: '1970-01-01 00:00:00.000', end_exclusive: '1970-01-01 00:00:00.300', channel: '=fixture', unit: '%', value: 1.25 },
    { start: '1970-01-01 00:00:00.300', end_exclusive: '1970-01-01 00:00:01.000', channel: 'Level', unit: 'm', value: 1.25 },
  ])
  const selection = { start: 75, end: 650 }
  const selected = JSON.parse(await archiveChannelJson([base, changed], selection).text())
  expect(selected.intervals).toMatchObject([
    { start: '1970-01-01 00:00:00.075', end_exclusive: '1970-01-01 00:00:00.300', unit: '%', raw_word: 1250 },
    { start: '1970-01-01 00:00:00.300', end_exclusive: '1970-01-01 00:00:00.650', unit: 'm', raw_word: 1250 },
  ])
  const both = JSON.parse(await archiveChannelJson([base, changed], selection, { time: 'both', offset: 2 }).text())
  expect(both.intervals[0].start).toBe('1970-01-01 00:00:00.075')
  expect(Date.parse(both.intervals[0].start_local_estimated)).toBe(-1925)
  const local = await archiveChannelCsv([base], ';', undefined, { time: 'local', offset: 2 }).text()
  expect(local).toMatch(/^start_local_estimated;end_exclusive_local_estimated;channel_id/)
  const selectedCsv = await archiveChannelCsv([base, changed], ';', { start: 300, end: 650 }).text()
  expect(selectedCsv.split('\r\n').slice(1)).toEqual([
    '1970-01-01 00:00:00.300;1970-01-01 00:00:00.650;7;"Level";"m";1000000;1.25;1250', '',
  ])
})

it('exports only the selected monitoring points, including both boundaries', async () => {
  const channel = { number: '7', name: 'Flow', unit: 'L' }
  const points = [
    { time: 0, value: 3 }, { time: 1000, value: 4, source: 'archive' as const },
    { time: 2000, value: 5 }, { time: 3000, value: 6 },
  ]
  const selection = { start: 1000, end: 2000 }
  const file = liveChannelFile(channel, points, 'json', ',', selection)
  expect(JSON.parse(await file.blob.text()).samples).toMatchObject([
    { recorded_at_utc: '1970-01-01T00:00:01.000Z', value: 4 },
    { received_at_utc: '1970-01-01T00:00:02.000Z', value: 5 },
  ])
  const csv = await liveChannelFile(channel, points, 'csv', ',', selection).blob.text()
  expect(csv.split('\r\n')).toHaveLength(4)
})

it('uses the selected separator and format for monitoring data', async () => {
  const channel = { number: '7', name: '=fixture', unit: '%' }
  const points = [{ time: 0, value: null, breakBefore: true }]
  const csv = liveChannelFile(channel, points, 'csv', ';')
  expect(csv.name).toBe('live-series.csv')
  expect(await csv.blob.text()).toContain('1970-01-01T00:00:00.000Z;"7";"\'=fixture";"%";;1')
  const json = liveChannelFile(channel, points, 'json', ',')
  expect(json.name).toBe('live-series.json')
  expect(JSON.parse(await json.blob.text()).samples).toEqual([{
    received_at_utc: '1970-01-01T00:00:00.000Z',
    channel_number: '7',
    channel: '=fixture',
    unit: '%',
    value: null,
    break_before: true,
  }])
})

it('retains decimal live readings and treats placeholders as missing', () => {
  expect(parseLiveValue(' -1,25 ')).toBe(-1.25)
  expect(parseLiveValue('0')).toBe(0)
  expect(parseLiveValue('')).toBeNull()
  expect(parseLiveValue('1.5 ?')).toBeNull()
  expect(parseLiveValue('1e999')).toBeNull()
})
