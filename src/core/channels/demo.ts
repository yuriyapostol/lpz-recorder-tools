import type { LiveChannel } from './live-channel'
import type { PlotScale } from './plot'

export const demoDevice = {
  deviceType: 'R10(L/M)',
  serialNumber: 'D10001',
  manufacturedOn: '01/01/2026',
  firmwareVersion: 'v2.4.7',
  deviceName: 'R10 Demo',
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

const hourSeconds = 3600
const daySeconds = 24 * hourSeconds

function loadWindow(time: number, start: number, end: number, rise: number, fall: number) {
  return transition(0, 1, (time - start) / rise) - transition(0, 1, (time - end) / fall)
}

function dailyDemand(seconds: number) {
  const day = Math.floor(seconds / daySeconds)
  const hour = (seconds - day * daySeconds) / hourSeconds
  const shift = .6 * (unitSample(day, 193) - .5)
  const morning = .9 * loadWindow(hour, 5.5 + shift, 9.25 + shift, .85, 1.25)
  const midday = .25 * loadWindow(hour, 11.75, 14, .75, .9)
  const evening = 1.1 * loadWindow(hour, 16 + shift, 21.5 + shift, 1.1, 1.5)
  return (morning + midday + evening) * (.85 + .3 * unitSample(day, 287))
}

function pumpCycle(seconds: number) {
  const cycleSeconds = 52 * 60
  const cycle = Math.floor(seconds / cycleSeconds)
  const minutes = (seconds - cycle * cycleSeconds) / 60
  const start = 3 + 5 * unitSample(cycle, 97)
  return loadWindow(minutes, start, start + 19, 8, 10) * (.65 + .35 * unitSample(cycle, 71))
}

function valveAdjustment(seconds: number) {
  const phase = 2 * Math.PI * (seconds / (7 * 60) + .24 * drift(seconds, 36 * 60, 211))
  const amplitude = .86 + .14 * drift(seconds, 27 * 60, 389)
  return amplitude * (Math.sin(phase) + .18 * Math.sin(2 * phase - .7))
}

const variationByChannel = new Map<string, (seconds: number) => number>([
  ['1', seconds => -5 + 15 * dailyDemand(seconds - 5 * 60) + 2.9 * pumpCycle(seconds - 4 * 60) +
    3.2 * valveAdjustment(seconds - 52) + .8 * drift(seconds, 2 * hourSeconds, 31) + .09 * drift(seconds, 7, 83)],
  ['2', seconds => -4 + 10 * dailyDemand(seconds - 21 * 60) + 2.45 * pumpCycle(seconds - 14 * 60) +
    2.35 * valveAdjustment(seconds - 133) + .55 * drift(seconds - 14 * 60, 2 * hourSeconds, 31) +
    .075 * drift(seconds, 9, 127)],
  ['3', seconds => -.22 + .5 * dailyDemand(seconds) + .18 * pumpCycle(seconds) +
    .145 * valveAdjustment(seconds) + .045 * drift(seconds, hourSeconds, 43) + .009 * drift(seconds, 3, 59)],
  ['4', seconds => -2.6 + 5.8 * dailyDemand(seconds - 12) + 1.15 * pumpCycle(seconds - 8) +
    .9 * valveAdjustment(seconds - 9) + .22 * drift(seconds, hourSeconds, 43) + .027 * drift(seconds, 4, 97)],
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
