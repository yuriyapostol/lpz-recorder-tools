import { parseRecorderAddress, recorderAddress } from '../api/recorder-address'
import { validSeconds, validUnit, type TimeUnit } from '../core/channels/duration'
import { liveIntervalSeconds } from '../core/channels/live-polling'
import type { KnownPlotScale } from '../core/channels/plot'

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
const dynamicScaleKey = 'lpz-recorder-tools:dynamic-plot-scale'
const scalePrefix = 'lpz-recorder-tools:scales:'

export function loadDynamicPlotScale(storage: Storage) {
  return storage.getItem(dynamicScaleKey) === 'on'
}

export function storeDynamicPlotScale(storage: Storage, dynamic: boolean) {
  if (dynamic) storage.setItem(dynamicScaleKey, 'on')
  else storage.removeItem(dynamicScaleKey)
}

export function loadChannelScales(storage: Storage, profile: RecorderProfile): Record<string, KnownPlotScale> {
  const raw = storage.getItem(scalePrefix + profile.id)
  try {
    const saved = JSON.parse(raw ?? 'null') as {
      origin?: string; scales?: Record<string, KnownPlotScale>
    } | null
    if (saved?.origin !== profile.origin || !saved.scales || typeof saved.scales !== 'object') return {}
    return Object.fromEntries(Object.entries(saved.scales).filter(([, scale]) =>
      scale && Number.isFinite(scale.minimum) && Number.isFinite(scale.maximum) &&
      scale.minimum < scale.maximum && Number.isFinite(scale.observedAt)))
  } catch {
    return {}
  }
}

export function storeChannelScales(
  storage: Storage, profile: RecorderProfile, scales: Record<string, KnownPlotScale>,
) {
  storage.setItem(scalePrefix + profile.id, JSON.stringify({ origin: profile.origin, scales }))
}

function decodeProfile(id: string, json: string, demoOrigin?: string): RecorderProfile | undefined {
  try {
    const data = JSON.parse(json) as (Partial<RecorderProfile> & { periodMinutes?: number }) | null
    if (!data || typeof data.name !== 'string') return
    const origin = demoOrigin ?? (typeof data.origin === 'string'
      ? recorderAddress(parseRecorderAddress(data.origin))
      : undefined)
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
  const origin = recorderAddress(parseRecorderAddress(profile.origin))
  const { name, ...settings } = profileSettings(profile)
  storage.setItem(profilePrefix + profile.id, JSON.stringify({ name, origin, ...settings }))
}

export function removeRecorderProfile(storage: Storage, id: string) {
  storage.removeItem(profilePrefix + id)
  storage.removeItem(scalePrefix + id)
}

export function storeRecorderSelection(storage: Storage, id: string) {
  if (id) storage.setItem(selectionKey, id)
  else storage.removeItem(selectionKey)
}

export function storeInterfaceLanguage(storage: Storage, language: InterfaceLanguage) {
  storage.setItem(languageKey, language)
}

export type ArchiveTimeBasis = 'local' | 'recorder'
export type ArchiveTimeSettings = { time: ArchiveTimeBasis; correction?: number }

const archiveTimePrefix = 'lpz-recorder-tools:archive-time:'

type ArchiveTimeSource = { deviceType?: string; serialNumber?: string }

function archiveTimeKey(source?: ArchiveTimeSource) {
  if (source?.deviceType && source.serialNumber) {
    return archiveTimePrefix + JSON.stringify([source.deviceType, source.serialNumber])
  }
}

export function loadArchiveTimeSettings(storage: Storage, source?: ArchiveTimeSource): ArchiveTimeSettings | undefined {
  const key = archiveTimeKey(source)
  if (!key) return
  try {
    const settings = JSON.parse(storage.getItem(key) ?? 'null')
    if (settings?.time !== 'local' && settings?.time !== 'recorder') return
    const correction = typeof settings.correction === 'number' && Number.isInteger(settings.correction) &&
      Math.abs(settings.correction) <= 359_999 ? settings.correction : undefined
    return { time: settings.time, correction }
  } catch {
    return undefined
  }
}

export function storeArchiveTimeSettings(storage: Storage, settings: ArchiveTimeSettings, source?: ArchiveTimeSource) {
  const key = archiveTimeKey(source)
  if (key) storage.setItem(key, JSON.stringify(settings))
}
