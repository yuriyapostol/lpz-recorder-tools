import { demoChannels, demoDevice, demoSignal } from '../../core/channels/demo.ts'
import { RecorderError } from '../recorder-error.ts'
import { archivePeriod, archiveSizeLimit } from './lpz-archive.ts'

const headerSize = 12288
const blockSize = 4096
const payloadOffset = 156
const samplesPerBlock = (blockSize - payloadOffset) / 4
const encoder = new TextEncoder()

export function demoArchiveBounds(now = Date.now()) {
  return {
    from: new Date(now - 60 * 60_000).toISOString().slice(0, 19),
    to: new Date(now).toISOString().slice(0, 19),
  }
}

// Synthetic LPZP subset for the application's reader. All unobserved fields stay zero.
export function demoArchive(from: string, to: string, copiedAt = Date.now()) {
  const { start, end, name } = archivePeriod(from, to)
  const seconds = (end.milliseconds - start.milliseconds) / 1000
  const blocksPerChannel = Math.ceil(seconds / samplesPerBlock)
  const size = headerSize + demoChannels.length * blocksPerChannel * blockSize

  function stream(signal: AbortSignal, preview = false) {
    signal.throwIfAborted()
    if (preview && size > archiveSizeLimit) throw new RecorderError('archiveTooLarge')
    // Block links are unsigned 32-bit byte offsets.
    if (size > 2 ** 32) throw new RecorderError('invalidPeriod')
    const sources = demoChannels.map(channel => {
      const valueAt = demoSignal(channel)
      const title = encoder.encode(channel.name)
      const unit = encoder.encode(channel.unit)
      if (!valueAt || title.length >= 61 || unit.length >= 47) throw new RecorderError('invalidResponse')
      return { id: Number(channel.number), title, unit, scale: channel.scale, valueAt }
    })
    let index = 0
    return new ReadableStream<Uint8Array>({
      start(controller) {
        const header = new Uint8Array(headerSize)
        header.set(encoder.encode('LPZP'))
        const view = new DataView(header.buffer)
        view.setUint32(8, Math.floor(copiedAt / 1000), true)
        view.setUint32(12, headerSize, true)
        header.set(encoder.encode(demoDevice.deviceType), 32)
        header.set(encoder.encode(demoDevice.serialNumber), 64)
        header.set(encoder.encode(demoDevice.manufacturedOn), 96)
        header.set(encoder.encode(demoDevice.firmwareVersion), 128)
        header.set(encoder.encode(demoDevice.deviceName), 160)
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
        view.setInt32(120, Math.round(source.scale.minimum * 1000), true)
        view.setInt32(124, Math.round(source.scale.maximum * 1000), true)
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
    start: start.milliseconds,
    size,
    stream,
    async read(signal: AbortSignal) {
      return new Response(stream(signal, true), { headers: { 'Content-Type': 'application/octet-stream' } }).blob()
    },
    async write(destination: () => Promise<WritableStream<Uint8Array>>, signal: AbortSignal) {
      const body = stream(signal)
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
