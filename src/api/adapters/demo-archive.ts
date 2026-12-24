import { demoSignal } from '../../core/channels/demo'
import { RecorderError } from '../recorder-error'
import { createFetchJson } from '../transports/fetch-json'
import { archivePeriod, archiveSizeLimit } from './lpz-archive'
import { readLiveChannels } from './lpz-live'

const headerSize = 12288
const blockSize = 4096
const payloadOffset = 156
const samplesPerBlock = (blockSize - payloadOffset) / 4
const encoder = new TextEncoder()

// Synthetic LPZP subset for the application's reader. All unobserved fields stay zero.
export function demoArchive(origin: URL, from: string, to: string, fetcher?: typeof fetch) {
  const { start, end, name } = archivePeriod(from, to)
  const seconds = (end.milliseconds - start.milliseconds) / 1000
  const blocksPerChannel = Math.ceil(seconds / samplesPerBlock)

  async function stream(signal: AbortSignal, preview: boolean) {
    signal.throwIfAborted()
    const channels = await readLiveChannels(origin, createFetchJson(fetcher), signal)
    const size = headerSize + channels.length * blocksPerChannel * blockSize
    if (preview && size > archiveSizeLimit) throw new RecorderError('archiveTooLarge')
    // Block links are unsigned 32-bit byte offsets.
    if (size > 2 ** 32) throw new RecorderError('invalidPeriod')
    const sources = channels.map((channel, index) => {
      const valueAt = demoSignal(channel, index)
      const title = encoder.encode(channel.name)
      const unit = encoder.encode(channel.unit)
      if (!valueAt || title.length >= 61 || unit.length >= 47) throw new RecorderError('invalidResponse')
      return { id: Number(channel.number), title, unit, valueAt }
    })
    let index = 0
    return new ReadableStream<Uint8Array>({
      start(controller) {
        const header = new Uint8Array(headerSize)
        header.set(encoder.encode('LPZP'))
        new DataView(header.buffer).setUint32(12, headerSize, true)
        controller.enqueue(header)
      },
      async pull(controller) {
        if (index >= sources.length * blocksPerChannel) return controller.close()
        if (index % 32 === 0) await new Promise(resolve => setTimeout(resolve, 0))
        signal.throwIfAborted()
        const source = sources[Math.floor(index / blocksPerChannel)]
        const part = index % blocksPerChannel
        const offset = headerSize + index * blockSize
        const time = start.milliseconds + part * samplesPerBlock * 1000
        const count = Math.min(samplesPerBlock, seconds - part * samplesPerBlock)
        const bytes = new Uint8Array(blockSize)
        const view = new DataView(bytes.buffer)
        view.setUint32(0, blockSize, true)
        if (part > 0) view.setUint32(8, offset - blockSize, true)
        if (part + 1 < blocksPerChannel) view.setUint32(12, offset + blockSize, true)
        view.setUint32(20, source.id, true)
        bytes.set(source.title, 24)
        bytes.set(source.unit, 85)
        view.setUint32(132, 1_000_000, true)
        view.setBigInt64(136, BigInt(time) * 1000n, true)
        view.setBigInt64(144, BigInt(time + count * 1000) * 1000n, true)
        view.setUint32(152, 27, true)
        for (let i = 0; i < count; i++) {
          const value = Number(source.valueAt(time + i * 1000).replace(',', '.'))
          view.setInt32(payloadOffset + i * 4, Math.round(value * 1000), true)
        }
        index++
        controller.enqueue(bytes)
      },
    })
  }

  return {
    name: 'demo-' + name,
    async read(signal: AbortSignal) {
      return new Response(await stream(signal, true)).blob()
    },
    async write(destination: () => Promise<WritableStream<Uint8Array>>, signal: AbortSignal) {
      const body = await stream(signal, false)
      signal.throwIfAborted()
      try {
        await body.pipeTo(await destination(), { signal })
      } catch (error) {
        if (signal.aborted) throw error
        throw new RecorderError('archiveWrite')
      }
    },
  }
}
