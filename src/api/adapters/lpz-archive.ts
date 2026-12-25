import { RecorderError } from '../recorder-error.ts'
import { createFetchResponse } from '../transports/fetch-response.ts'

export const archiveSizeLimit = 8 * 1024 * 1024

function archiveDate(input: string) {
  const format = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/
  if (!format.test(input)) throw new RecorderError('invalidPeriod')
  const text = input.length === 16 ? input + ':00' : input
  // Compare calendar fields without applying the browser's timezone.
  const milliseconds = Date.parse(text + 'Z')
  if (!Number.isFinite(milliseconds) || new Date(milliseconds).toISOString().slice(0, 19) !== text) {
    throw new RecorderError('invalidPeriod')
  }
  return { text, milliseconds }
}

export function archivePeriod(from: string, to: string) {
  const start = archiveDate(from)
  const end = archiveDate(to)
  if (end.milliseconds <= start.milliseconds) throw new RecorderError('invalidPeriod')
  return {
    start, end,
    name: `archive-${start.text.replaceAll(':', '-')}.lpr`,
  }
}

export function archiveRequest(origin: URL, from: string, to: string) {
  const { start, end, name } = archivePeriod(from, to)
  return { url: new URL(`/archive+choose_${start.text}_${end.text}`, origin), name }
}

export function recorderArchive(origin: URL, from: string, to: string, fetcher?: typeof fetch) {
  const { url, name } = archiveRequest(origin, from, to)
  return {
    name,
    read: (signal?: AbortSignal) => createFetchResponse(fetcher)(url, readArchiveBody, signal),
    readTimed(signal: AbortSignal) {
      const sentAt = Date.now()
      return createFetchResponse(fetcher)(url, async response => {
        const receivedAt = Date.now()
        return { blob: await readArchiveBody(response), sentAt, receivedAt }
      }, signal)
    },
    write: (destination: () => Promise<WritableStream<Uint8Array>>, signal?: AbortSignal) =>
      createWriteArchive(fetcher)(url, destination, signal),
  }
}

export function createReadArchive(fetcher?: typeof fetch) {
  return async (origin: URL, from: string, to: string, signal?: AbortSignal) => {
    const request = recorderArchive(origin, from, to, fetcher)
    return { blob: await request.read(signal), name: request.name }
  }
}

export function createWriteArchive(fetcher?: typeof fetch) {
  const fetchResponse = createFetchResponse(fetcher, null)
  return (url: URL, createDestination: () => Promise<WritableStream<Uint8Array>>, signal?: AbortSignal) =>
    fetchResponse(url, async (response) => {
      if (!response.body) throw new RecorderError('invalidResponse')
      try {
        const prefix = new Uint8Array(4)
        let prefixSize = 0
        const verifySignature = new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            const size = Math.min(prefix.length - prefixSize, chunk.length)
            if (prefixSize < prefix.length) {
              prefix.set(chunk.subarray(0, size), prefixSize)
              prefixSize += size
              if (prefixSize < prefix.length) return
              if (new DataView(prefix.buffer).getUint32(0) !== 0x4c505a50) {
                throw new RecorderError('invalidResponse')
              }
              controller.enqueue(prefix)
            }
            if (chunk.length > size) controller.enqueue(chunk.subarray(size))
          },
          flush() {
            if (prefixSize < prefix.length) throw new RecorderError('invalidResponse')
          },
        })
        const destination = await createDestination()
        await response.body.pipeThrough(verifySignature, { signal }).pipeTo(destination, { signal })
      } catch (error) {
        if (!response.body.locked) await response.body.cancel().catch(() => undefined)
        if (signal?.aborted || error instanceof RecorderError) throw error
        throw new RecorderError('archiveWrite')
      }
    }, signal)
}

async function readArchiveBody(response: Response) {
  if (Number(response.headers.get('Content-Length')) > archiveSizeLimit) {
    await response.body?.cancel().catch(() => undefined)
    throw new RecorderError('archiveTooLarge')
  }
  if (!response.body) throw new RecorderError('invalidResponse')

  const reader = response.body.getReader()
  const parts: ArrayBuffer[] = []
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return new Blob(parts, { type: 'application/octet-stream' })
      size += value.byteLength
      if (size > archiveSizeLimit) {
        await reader.cancel().catch(() => undefined)
        throw new RecorderError('archiveTooLarge')
      }
      parts.push(value.slice().buffer)
    }
  } finally {
    reader.releaseLock()
  }
}
