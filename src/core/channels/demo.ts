import type { LiveChannel } from './live-channel'

// Static hosting supplies the baseline. Vary only numeric readings, preserving precision.
export function demoSignal(channel: LiveChannel, index: number) {
  const match = /^-?\d+(?:([.,])(\d+))?$/.exec(channel.value)
  if (!match) return
  const base = Number(channel.value.replace(',', '.'))
  const precision = match[2]?.length ?? 0
  return (time: number) => {
    const wave = Math.sin(time / 30_000 + index)
    return (base * (1 + 0.03 * wave)).toFixed(precision).replace('.', match[1] ?? '.')
  }
}

export function simulateReadings(channels: LiveChannel[], time: number): LiveChannel[] {
  return channels.map((channel, index) => {
    const signal = demoSignal(channel, index)
    return signal ? { ...channel, value: signal(time) } : channel
  })
}
