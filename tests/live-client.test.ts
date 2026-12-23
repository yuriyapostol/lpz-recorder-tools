import demoJson from '../public/demo/json?raw'
import { describe, expect, it, vi } from 'vitest'
import { readLiveChannels } from '../src/api/adapters/lpz-live'
import { parseRecorderOrigin } from '../src/api/recorder-origin'
import { createFetchJson } from '../src/api/transports/fetch-json'
import { simulateReadings } from '../src/core/channels/demo'
import liveFixture from './fixtures/live-channels.json'

const origin = parseRecorderOrigin('recorder.test')

describe('recorder address', () => {
  it.each([
    [' recorder.test:8080 ', 'http://recorder.test:8080'],
    ['https://recorder.test/', 'https://recorder.test'],
    ['http://[fd00::2]:8080/', 'http://[fd00::2]:8080'],
  ])('normalizes %s', (address, expected) => {
    expect(parseRecorderOrigin(address).origin).toBe(expected)
  })

  it.each([
    '',
    'recorder.test/path',
    'recorder.test?',
    'recorder.test#',
    'http://user:password@recorder.test',
    'ftp://recorder.test',
  ])('rejects %s', (address) => {
    expect(() => parseRecorderOrigin(address)).toThrow('invalidAddress')
  })
})

describe('live channels', () => {
  it('reads the bundled demo under the application path and varies only its values', async () => {
    const demo = new URL('https://example.test/tools/demo/')
    const channels = await readLiveChannels(demo, async (url) => {
      expect(url.href).toBe('https://example.test/tools/demo/json')
      return JSON.parse(demoJson)
    })
    const first = simulateReadings(channels, 0)
    const next = simulateReadings(channels, 10_000)
    expect(next).not.toEqual(first)
    expect(next.map(({ number, name, unit }) => ({ number, name, unit }))).toEqual(
      channels.map(({ number, name, unit }) => ({ number, name, unit })),
    )
  })

  it('fetches the observed path and preserves device strings', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(liveFixture), {
        headers: { 'Content-Type': 'application/jsonrequest' },
      }),
    )

    const channels = await readLiveChannels(origin, createFetchJson(fetcher))

    expect(fetcher).toHaveBeenCalledExactlyOnceWith(new URL('http://recorder.test/json'), {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: expect.any(AbortSignal),
    })
    expect(channels).toEqual([
      { number: '1', name: 'Тестова температура', value: '12,30', unit: '°C' },
      { number: '2', name: 'Тестовий канал', value: '', unit: '' },
    ])
  })

  it('accepts an empty channel list', async () => {
    await expect(readLiveChannels(origin, async () => ({ channels: [] }))).resolves.toEqual([])
  })

  it.each([null, {}, { channels: {} }, { channels: [{ Number: 1 }] }])(
    'rejects an unrecognized response: %j',
    async (response) => {
      await expect(readLiveChannels(origin, async () => response)).rejects.toMatchObject({
        code: 'invalidResponse',
      })
    },
  )
})

describe('Fetch transport', () => {
  const url = new URL('/json', origin)

  it('retains an HTTP failure status', async () => {
    const readJson = createFetchJson(async () => new Response(null, { status: 503 }))
    await expect(readJson(url)).rejects.toMatchObject({ code: 'http', status: 503 })
  })

  it('distinguishes invalid JSON from reachability failures', async () => {
    const invalid = createFetchJson(async () => new Response('<html>'))
    const unavailable = createFetchJson(async () => { throw new TypeError('Failed to fetch') })

    await expect(invalid(url)).rejects.toMatchObject({ code: 'invalidResponse' })
    await expect(unavailable(url)).rejects.toMatchObject({ code: 'network' })
  })

  it('times out while waiting for the response body', async () => {
    const readJson = createFetchJson(async (_url, init) => new Response(new ReadableStream({
      start(controller) {
        init?.signal?.addEventListener('abort', () => controller.error(init.signal?.reason))
      },
    })), 20)

    await expect(readJson(url)).rejects.toMatchObject({ code: 'timeout' })
  })

  it('honors explicit cancellation', async () => {
    const cancellation = new AbortController()
    const readJson = createFetchJson(async (_url, init) => {
      init?.signal?.throwIfAborted()
      return new Response('{}')
    })

    cancellation.abort()
    await expect(readJson(url, cancellation.signal)).rejects.toMatchObject({ code: 'aborted' })
  })
})
