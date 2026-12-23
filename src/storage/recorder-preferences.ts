import { parseRecorderOrigin } from '../api/recorder-origin'
import { liveIntervalSeconds } from '../core/channels/live-polling'

export function isValidRefreshInterval(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 86400
}

export interface RecorderProfile {
  id: string
  name: string
  origin: string
  refreshIntervalSeconds?: number
}

export type InterfaceLanguage = 'uk' | 'en'

const profilePrefix = 'lpz-recorder-tools:profile:'
const languageKey = 'lpz-recorder-tools:language'
const selectionKey = 'lpz-recorder-tools:selection'

function decodeProfile(id: string, json: string): RecorderProfile | undefined {
  try {
    const data = JSON.parse(json) as Partial<RecorderProfile> | null
    if (!data || typeof data.name !== 'string' || typeof data.origin !== 'string') return

    return {
      id, name: data.name, origin: parseRecorderOrigin(data.origin).origin,
      refreshIntervalSeconds: isValidRefreshInterval(data.refreshIntervalSeconds)
        ? data.refreshIntervalSeconds : liveIntervalSeconds,
    }
  } catch {
    return undefined
  }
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

export function storeRecorderProfile(storage: Storage, profile: RecorderProfile) {
  const origin = parseRecorderOrigin(profile.origin).origin
  const refreshIntervalSeconds = profile.refreshIntervalSeconds ?? liveIntervalSeconds
  if (!isValidRefreshInterval(refreshIntervalSeconds)) throw new RangeError('invalidRefreshInterval')
  storage.setItem(profilePrefix + profile.id, JSON.stringify({ name: profile.name.trim(), origin, refreshIntervalSeconds }))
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
