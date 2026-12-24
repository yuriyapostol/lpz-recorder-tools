export const secondsPerDay = 86400
export const defaultPeriodSeconds = 15 * 60
export const units = [3600, 60, 1] as const
export type TimeUnit = typeof units[number]

export function validSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= secondsPerDay
}

export function validUnit(seconds: number | undefined, unit: unknown) {
  return units.find(candidate => candidate === unit && seconds !== undefined && seconds % candidate === 0)
}

export interface Duration {
  amount: number | string
  unit: TimeUnit
}

export function duration(seconds: number, preferred?: TimeUnit): Duration {
  const unit = validUnit(seconds, preferred) ?? units.find(candidate => seconds % candidate === 0) ?? 1
  return { amount: seconds / unit, unit }
}

export function toSeconds({ amount, unit }: Duration) {
  if (typeof amount !== 'number' || !Number.isInteger(amount)) return
  const seconds = amount * unit
  if (validSeconds(seconds)) return seconds
}
