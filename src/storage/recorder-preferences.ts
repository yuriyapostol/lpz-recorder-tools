import { parseRecorderOrigin } from '../api/recorder-origin'
import { periodsInMinutes } from '../core/channels/live-history'
import { liveIntervalSeconds } from '../core/channels/live-polling'

export function isValidRefreshInterval(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 86400
}

export const defaultPeriodMinutes = 15
export type DisplayPeriod = typeof periodsInMinutes[number]

function isDisplayPeriod(value: unknown): value is DisplayPeriod {
  return periodsInMinutes.some(period => period === value)
}

export interface RecorderProfile {
  id: string
  name: string
  origin: string
  refreshIntervalSeconds?: number
  periodMinutes?: DisplayPeriod
}

export type InterfaceLanguage = 'uk' | 'en'

const profilePrefix = 'lpz-recorder-tools:profile:'
const languageKey = 'lpz-recorder-tools:language'
const selectionKey = 'lpz-recorder-tools:selection'

function decodeProfile(id: string, json: string, demoOrigin?: string): RecorderProfile | undefined {
  try {
    const data = JSON.parse(json) as Partial<RecorderProfile> | null
    if (!data || typeof data.name !== 'string') return
    const origin = demoOrigin ?? (typeof data.origin === 'string' ? parseRecorderOrigin(data.origin).origin : undefined)
    if (!origin) return

    return {
      id, name: data.name, origin,
      periodMinutes: isDisplayPeriod(data.periodMinutes) ? data.periodMinutes : undefined,
      refreshIntervalSeconds: isValidRefreshInterval(data.refreshIntervalSeconds)
        ? data.refreshIntervalSeconds : liveIntervalSeconds,
    }
  } catch {
    return undefined
  }
}

const demoKey = 'lpz-recorder-tools:demo'

export function loadDemoProfile(storage: Storage, demo: RecorderProfile) {
  const json = storage.getItem(demoKey)
  return (json && decodeProfile(demo.id, json, demo.origin)) || demo
}

export function loadRecorderPreferences(storage: Storage, demo?: RecorderProfile) {
  const profiles: RecorderProfile[] = []
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index)
    if (!key?.startsWith(profilePrefix)) continue

    const id = key.slice(profilePrefix.length)
    const json = storage.getItem(key)
    const profile = id && json ? decodeProfile(id, json) : undefined
    if (profile && id !== demo?.id) profiles.push(profile)
  }

  const selectedId = storage.getItem(selectionKey)
  const language: InterfaceLanguage = storage.getItem(languageKey) === 'en' ? 'en' : 'uk'
  return {
    profiles,
    selected: demo?.id === selectedId ? demo : profiles.find((profile) => profile.id === selectedId),
    language,
  }
}

function profileSettings(profile: RecorderProfile) {
  const refreshIntervalSeconds = profile.refreshIntervalSeconds ?? liveIntervalSeconds
  if (!isValidRefreshInterval(refreshIntervalSeconds)) throw new RangeError('invalidRefreshInterval')
  const periodMinutes = profile.periodMinutes
  if (periodMinutes !== undefined && !isDisplayPeriod(periodMinutes)) throw new RangeError('invalidPeriod')
  return { name: profile.name.trim(), refreshIntervalSeconds, periodMinutes }
}

export function storeDemoProfile(storage: Storage, profile: RecorderProfile) {
  storage.setItem(demoKey, JSON.stringify(profileSettings(profile)))
}

export function storeRecorderProfile(storage: Storage, profile: RecorderProfile) {
  const origin = parseRecorderOrigin(profile.origin).origin
  const { name, refreshIntervalSeconds, periodMinutes } = profileSettings(profile)
  storage.setItem(profilePrefix + profile.id, JSON.stringify({ name, origin, refreshIntervalSeconds, periodMinutes }))
}

export function removeRecorderProfile(storage: Storage, id: string) {
  storage.removeItem(profilePrefix + id)
}

export function storeRecorderSelection(storage: Storage, id: string) {
  if (id) storage.setItem(selectionKey, id)
  else storage.removeItem(selectionKey)
}

export function storeInterfaceLanguage(storage: Storage, language: InterfaceLanguage) {
  storage.setItem(languageKey, language)
}
