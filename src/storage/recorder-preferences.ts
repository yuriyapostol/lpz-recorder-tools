import { parseRecorderOrigin } from '../api/recorder-origin'
import { validSeconds, validUnit, type TimeUnit } from '../core/channels/duration'
import { liveIntervalSeconds } from '../core/channels/live-polling'

export interface RecorderProfile {
  id: string
  name: string
  origin: string
  refreshIntervalSeconds?: number
  periodSeconds?: number
  intervalUnit?: TimeUnit
  periodUnit?: TimeUnit
  collapsedChannels?: string[]
}

export type InterfaceLanguage = 'uk' | 'en'

const profilePrefix = 'lpz-recorder-tools:profile:'
const languageKey = 'lpz-recorder-tools:language'
const selectionKey = 'lpz-recorder-tools:selection'

function decodeProfile(id: string, json: string, demoOrigin?: string): RecorderProfile | undefined {
  try {
    const data = JSON.parse(json) as (Partial<RecorderProfile> & { periodMinutes?: number }) | null
    if (!data || typeof data.name !== 'string') return
    const origin = demoOrigin ?? (typeof data.origin === 'string' ? parseRecorderOrigin(data.origin).origin : undefined)
    if (!origin) return

    const legacyMinutes = data.periodMinutes
    const period = data.periodSeconds ?? (typeof legacyMinutes === 'number' &&
      [1, 2, 5, 15, 60, 300, 1440].includes(legacyMinutes) ? legacyMinutes * 60 : undefined)
    const periodSeconds = validSeconds(period) ? period : undefined
    const refreshIntervalSeconds = validSeconds(data.refreshIntervalSeconds)
      ? data.refreshIntervalSeconds : liveIntervalSeconds
    return {
      id, name: data.name, origin, periodSeconds, refreshIntervalSeconds,
      collapsedChannels: Array.isArray(data.collapsedChannels)
        ? data.collapsedChannels.filter(key => typeof key === 'string') : undefined,
      intervalUnit: validUnit(refreshIntervalSeconds, data.intervalUnit),
      periodUnit: validUnit(periodSeconds, data.periodUnit),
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
  if (!validSeconds(refreshIntervalSeconds)) throw new RangeError('invalidRefreshInterval')
  const periodSeconds = profile.periodSeconds
  if (periodSeconds !== undefined && !validSeconds(periodSeconds)) throw new RangeError('invalidPeriod')
  return {
    name: profile.name.trim(), refreshIntervalSeconds, periodSeconds,
    collapsedChannels: profile.collapsedChannels,
    intervalUnit: validUnit(refreshIntervalSeconds, profile.intervalUnit),
    periodUnit: validUnit(periodSeconds, profile.periodUnit),
  }
}

export function storeDemoProfile(storage: Storage, profile: RecorderProfile) {
  storage.setItem(demoKey, JSON.stringify(profileSettings(profile)))
}

export function storeRecorderProfile(storage: Storage, profile: RecorderProfile) {
  const origin = parseRecorderOrigin(profile.origin).origin
  const { name, ...settings } = profileSettings(profile)
  storage.setItem(profilePrefix + profile.id, JSON.stringify({ name, origin, ...settings }))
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
