import type { LiveChannel } from '../../core/channels/live-channel'
import { RecorderError } from '../recorder-error'
import type { ReadJson } from '../transports/fetch-json'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export async function readLiveChannels(
  origin: URL,
  readJson: ReadJson,
  signal?: AbortSignal,
): Promise<LiveChannel[]> {
  const data = await readJson(new URL('/json', origin), signal)
  if (!isRecord(data) || !Array.isArray(data.channels)) {
    throw new RecorderError('invalidResponse')
  }

  return data.channels.map((channel: unknown) => {
    if (!isRecord(channel)) throw new RecorderError('invalidResponse')

    const { Number: number, channelName: name, channelValue: value, channelUnits: unit } = channel
    if (
      typeof number !== 'string' ||
      typeof name !== 'string' ||
      typeof value !== 'string' ||
      typeof unit !== 'string'
    ) {
      throw new RecorderError('invalidResponse')
    }

    return { number, name, value, unit }
  })
}
