import type { LiveChannel } from './live-channel'

// Static hosting supplies the baseline. Vary only numeric readings, preserving precision.
export function simulateReadings(channels: LiveChannel[], time: number): LiveChannel[] {
  return channels.map((channel, index) => {
    const match = /^-?\d+(?:([.,])(\d+))?$/.exec(channel.value)
    if (!match) return channel

    const base = Number(channel.value.replace(',', '.'))
    const wave = Math.sin(time / 30_000 + index)
    const value = (base * (1 + 0.03 * wave)).toFixed(match[2]?.length ?? 0)
    return { ...channel, value: value.replace('.', match[1] ?? '.') }
  })
}
