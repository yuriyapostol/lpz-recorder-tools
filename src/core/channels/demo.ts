import type { LiveChannel } from './live-channel'
import type { PlotScale } from './plot'

export const demoDevice = {
  deviceType: 'LPZ Demo',
  serialNumber: 'DEMO-0001',
  manufacturedOn: '01/01/2026',
  firmwareVersion: 'Demo 1.0',
  deviceName: 'LPZ Recorder Tools Demo',
}

export const demoChannels: (LiveChannel & { scale: PlotScale })[] = [
  { number: '1', name: 'Температура подачі', value: '62,4', unit: '°C', scale: { minimum: 0, maximum: 100 } },
  { number: '2', name: 'Температура повернення', value: '47,8', unit: '°C', scale: { minimum: 0, maximum: 100 } },
  { number: '3', name: 'Тиск', value: '2,35', unit: 'бар', scale: { minimum: 0, maximum: 4 } },
  { number: '4', name: 'Витрата', value: '8,16', unit: 'м³/год', scale: { minimum: 0, maximum: 16 } },
]

function unitSample(index: number, seed: number) {
  // The same time and seed must give the same reading in live data and archives.
  const value = Math.imul(index ^ seed, 0x45d9f3b)
  const mixed = Math.imul(value ^ (value >>> 16), 0x45d9f3b)
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 2 ** 32
}

function transition(from: number, to: number, fraction: number) {
  const progress = Math.max(0, Math.min(1, fraction))
  return from + (to - from) * progress * progress * (3 - 2 * progress)
}

function drift(seconds: number, period: number, seed: number) {
  const index = Math.floor(seconds / period)
  return 2 * transition(unitSample(index, seed), unitSample(index + 1, seed), seconds / period - index) - 1
}

const operatingLevels = [-.75, -.48, -.15, .2, .5, .8]
function operatingLevel(index: number) {
  return operatingLevels[Math.floor(unitSample(index, 193) * operatingLevels.length)]
}

function load(seconds: number, responseSeconds: number) {
  const stageSeconds = 190
  const stage = Math.floor(seconds / stageSeconds)
  const changeAt = stage * stageSeconds + 12 + 50 * unitSample(stage, 287)
  return transition(operatingLevel(stage - 1), operatingLevel(stage), (seconds - changeAt) / responseSeconds)
}

const variationByChannel = new Map<string, (seconds: number) => number>([
  ['1', seconds => 5.4 * load(seconds - 18, 100) + 1.3 * drift(seconds, 900, 31) + .12 * drift(seconds, 7, 83)],
  ['2', seconds => 4.7 * load(seconds - 75, 125) + .9 * drift(seconds - 60, 900, 31) + .1 * drift(seconds, 9, 127)],
  ['3', seconds => .32 * load(seconds, 8) + .09 * (load(seconds, 5) - load(seconds, 24)) + .022 * drift(seconds, 3, 59)],
  ['4', seconds => 2.1 * load(seconds, 21) + .11 * drift(seconds, 17, 71) + .055 * drift(seconds, 4, 97)],
])

// Vary only numeric readings, preserving precision.
export function demoSignal(channel: LiveChannel) {
  const match = /^-?\d+(?:([.,])(\d+))?$/.exec(channel.value)
  const variation = variationByChannel.get(channel.number)
  if (!match || !variation) return
  const base = Number(channel.value.replace(',', '.'))
  const precision = match[2]?.length ?? 0
  return (time: number) => (base + variation(time / 1000)).toFixed(precision).replace('.', match[1] ?? '.')
}

export function simulateReadings(channels: readonly LiveChannel[], time: number): LiveChannel[] {
  return channels.map(channel => {
    const signal = demoSignal(channel)
    return signal ? { ...channel, value: signal(time) } : channel
  })
}

export function demoChannelResponse(time?: number) {
  const channels = time === undefined ? demoChannels : simulateReadings(demoChannels, time)
  return {
    channels: channels.map(({ number, name, value, unit }) => ({
      Number: number, channelName: name, channelValue: value, channelUnits: unit,
    })),
  }
}
