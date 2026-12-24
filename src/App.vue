<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ArchiveView from './ArchiveView.vue'
import ChannelReadings from './ChannelReadings.vue'
import LiveChart from './LiveChart.vue'
import RecorderSettingsDialog from './RecorderSettingsDialog.vue'
import RecorderInput from './RecorderInput.vue'
import { readLiveChannels } from './api/adapters/lpz-live'
import { RecorderError } from './api/recorder-error'
import { parseRecorderOrigin } from './api/recorder-origin'
import { createFetchJson } from './api/transports/fetch-json'
import { defaultPeriodSeconds } from './core/channels/duration'
import { createLiveHistory } from './core/channels/live-history'
import { simulateReadings } from './core/channels/demo'
import type { LiveChannel } from './core/channels/live-channel'
import { createLivePolling, liveIntervalSeconds } from './core/channels/live-polling'
import {
  loadDemoProfile,
  storeDemoProfile,
  loadRecorderPreferences,
  removeRecorderProfile,
  storeInterfaceLanguage,
  storeRecorderProfile,
  storeRecorderSelection,
} from './storage/recorder-preferences'
import type { RecorderProfile } from './storage/recorder-preferences'

interface Snapshot {
  receivedAt: Date
  channels: LiveChannel[]
}

const { t, locale } = useI18n()
const languages = { uk: 'UA', en: 'EN' }
const sections = { live: 'liveView', archive: 'archive.heading' } as const
const sectionLinks = { live: '#monitoring', archive: '#archives' }
const demo = shallowRef<RecorderProfile>({ id: 'demo', name: '', origin: new URL('demo/', document.baseURI).href })

const readJson = createFetchJson()
const profiles = shallowRef<RecorderProfile[]>([])
const selectedId = ref('')
const address = ref('')
const isDemo = computed(() => address.value.trim() === demo.value.origin)
const recorderInput = ref<InstanceType<typeof RecorderInput>>()
const pending = ref(false)
const monitoring = ref(false)
const view = ref<'live' | 'archive'>('live')
const visible = ref(!document.hidden)
const snapshot = shallowRef<Snapshot>()
let liveHistory = createLiveHistory()
const history = shallowRef(liveHistory.view())
let historyBreak = true
const error = shallowRef<RecorderError>()
const storageIssue = ref(false)
const profileDialog = ref<InstanceType<typeof RecorderSettingsDialog>>()
const activeOrigin = shallowRef<URL>()

try {
  demo.value = loadDemoProfile(window.localStorage, demo.value)
  const saved = loadRecorderPreferences(window.localStorage, demo.value)
  profiles.value = saved.profiles
  selectedId.value = saved.selected?.id ?? ''
  address.value = saved.selected?.origin ?? ''
  locale.value = saved.language
} catch {
  storageIssue.value = true
}

const orderedProfiles = computed(() =>
  [...profiles.value].sort((left, right) =>
    (left.name || left.origin).localeCompare(right.name || right.origin, locale.value),
  ),
)
const options = computed(() => [{ ...demo.value, name: demo.value.name || t('demo') }, ...orderedProfiles.value])
const archiveDefaultRecorder = computed(() => {
  if (isDemo.value) return demo.value.origin
  if (activeOrigin.value) return activeOrigin.value.origin
  try { return parseRecorderOrigin(address.value).origin } catch { return '' }
})
const archiveRecorders = computed(() => {
  const preferred = archiveDefaultRecorder.value
  const byOrigin = new Map(options.value.map(profile => [profile.origin, profile]))
  if (preferred && !byOrigin.has(preferred)) return [{ origin: preferred, name: '' }, ...byOrigin.values()]
  return [...byOrigin.values()]
})
const selectedProfile = computed(() => isDemo.value ? demo.value : profiles.value.find(profile => profile.id === selectedId.value))
const periodSeconds = computed(() => selectedProfile.value?.periodSeconds ?? defaultPeriodSeconds)
const refreshIntervalSeconds = computed(() => selectedProfile.value?.refreshIntervalSeconds ?? liveIntervalSeconds)
const polling = createLivePolling(readCurrent, () => visible.value, () => refreshIntervalSeconds.value)
watch(refreshIntervalSeconds, () => polling.intervalChanged())
const addressInvalid = computed(() => error.value?.code === 'invalidAddress')
document.documentElement.lang = locale.value
watch(locale, (language) => {
  document.documentElement.lang = language
  withStorage((storage) => storeInterfaceLanguage(storage, language === 'en' ? 'en' : 'uk'))
})

function updateVisibility() {
  visible.value = !document.hidden
  if (!visible.value) historyBreak = true
  polling.visibilityChanged()
}

onMounted(() => document.addEventListener('visibilitychange', updateVisibility))
onUnmounted(() => {
  document.removeEventListener('visibilitychange', updateVisibility)
  polling.stop()
})

function withStorage(operation: (storage: Storage) => void) {
  try {
    operation(window.localStorage)
    storageIssue.value = false
    return true
  } catch {
    storageIssue.value = true
    return false
  }
}

function stopMonitoring() {
  monitoring.value = false
  historyBreak = true
  polling.stop()
}

function clearReadings() {
  stopMonitoring()
  activeOrigin.value = undefined
  snapshot.value = undefined
  liveHistory = createLiveHistory()
  history.value = liveHistory.view()
  error.value = undefined
}


function updateAddress(value: string, chosenId?: string) {
  let normalized = value.trim()
  if (normalized !== demo.value.origin) {
    try { normalized = parseRecorderOrigin(value).origin } catch { /* Keep incomplete input. */ }
  }
  const profile = options.value.find(item => chosenId ? item.id === chosenId : item.origin === normalized)
  if (value !== address.value) clearReadings()
  address.value = value
  const id = profile?.id ?? ''
  if (selectedId.value !== id) {
    selectedId.value = id
    withStorage((storage) => storeRecorderSelection(storage, id))
  }
}

function openProfileEditor() {
  storageIssue.value = false
  profileDialog.value?.showModal()
}

function persistProfile(profile: RecorderProfile) {
  if (!withStorage((storage) => storeRecorderProfile(storage, profile))) return false
  profiles.value = [...profiles.value.filter((entry) => entry.id !== profile.id), profile]
  selectedId.value = profile.id
  address.value = profile.origin
  withStorage((storage) => storeRecorderSelection(storage, profile.id))
  return true
}

function saveCollapsedChannels(id: string, collapsedChannels: string[]) {
  if (id === demo.value.id) {
    demo.value = { ...demo.value, collapsedChannels }
    withStorage(storage => storeDemoProfile(storage, demo.value))
    return
  }
  const profile = profiles.value.find(item => item.id === id)
  if (!profile) return
  const updated = { ...profile, collapsedChannels }
  profiles.value = profiles.value.map(item => item.id === id ? updated : item)
  withStorage(storage => storeRecorderProfile(storage, updated))
}

function saveProfile(settings: Omit<RecorderProfile, 'id'>) {
  if (isDemo.value) {
    const profile = { ...demo.value, ...settings }
    if (!withStorage(storage => storeDemoProfile(storage, profile))) return
    demo.value = profile
    profileDialog.value?.close()
    return
  }
  const previous = selectedProfile.value ?? profiles.value.find(item => item.origin === settings.origin)
  const profile = {
    ...settings,
    collapsedChannels: previous?.collapsedChannels,
    id: previous?.id ?? crypto.randomUUID(),
  }
  if (!persistProfile(profile)) return
  if (activeOrigin.value?.origin !== profile.origin) clearReadings()
  profileDialog.value?.close()
}

function deleteProfile() {
  const profile = selectedProfile.value
  if (isDemo.value || !profile || !window.confirm(t('confirmDelete', { name: profile.name || profile.origin }))) {
    return
  }
  if (!withStorage((storage) => removeRecorderProfile(storage, profile.id))) return
  profiles.value = profiles.value.filter((entry) => entry.id !== profile.id)
  updateAddress('')
  profileDialog.value?.close()
}

function toggleMonitoring() {
  recorderInput.value?.close()
  if (monitoring.value) {
    stopMonitoring()
    return
  }
  let origin: URL
  try {
    origin = isDemo.value ? new URL(demo.value.origin) : parseRecorderOrigin(address.value)
  } catch (failure) {
    if (!(failure instanceof RecorderError)) throw failure
    error.value = failure
    return
  }
  if (!isDemo.value) {
    const existing = selectedProfile.value?.origin === origin.origin
      ? selectedProfile.value
      : profiles.value.find(profile => profile.origin === origin.origin)
    persistProfile(existing ?? {
      id: crypto.randomUUID(), name: '', origin: origin.origin, refreshIntervalSeconds: liveIntervalSeconds,
    })
  }
  error.value = undefined
  activeOrigin.value = origin
  monitoring.value = true
  polling.start()
}

async function readCurrent(signal: AbortSignal): Promise<boolean> {
  const origin = activeOrigin.value
  if (!origin) return false

  pending.value = true
  try {
    const channels = await readLiveChannels(origin, readJson, signal)
    if (signal.aborted) return false
    const receivedAt = new Date()
    snapshot.value = {
      channels: isDemo.value ? simulateReadings(channels, receivedAt.getTime()) : channels,
      receivedAt,
    }
    liveHistory.append(receivedAt.getTime(), snapshot.value.channels, historyBreak)
    history.value = liveHistory.view()
    historyBreak = false
    error.value = undefined
    return true
  } catch (failure) {
    if (!signal.aborted) {
      historyBreak = true
      error.value = failure instanceof RecorderError ? failure : new RecorderError('network')
    }
    return false
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <header class="row">
    <div class="header-left">
      <h1>LPZ Recorder Tools</h1>
      <span class="header-divider" aria-hidden="true">|</span>
      <nav class="header-switch" :aria-label="t('workspace')">
        <template v-for="(label, section) in sections" :key="section">
          <span v-if="view === section" aria-current="page">{{ t(label) }}</span>
          <a v-else :href="sectionLinks[section]" @click.prevent="view = section">{{ t(label) }}</a>
        </template>
      </nav>
    </div>
    <div class="header-switch" role="group" :aria-label="t('language')">
      <template v-for="(label, code) in languages" :key="code">
        <span v-if="locale === code" aria-current="true">{{ label }}</span>
        <a v-else :href="'?lang=' + code + sectionLinks[view]" @click.prevent="locale = code">{{ label }}</a>
      </template>
    </div>
  </header>

  <main>
    <div v-show="view === 'live'">
    <form @submit.prevent="toggleMonitoring">
      <div>
        <span class="field-label">{{ t('recorder') }}</span>
        <div class="row">
          <RecorderInput id="recorder-address" ref="recorderInput" :value="address" :options="options"
            :selected-id="selectedId"
            :invalid="addressInvalid" :described-by="addressInvalid ? 'read-error' : undefined" @change="updateAddress" />
          <button type="submit" :disabled="!monitoring && !address.trim()">
            {{ monitoring ? t('pause') : snapshot ? t('resume') : t('connect') }}
          </button>
          <button type="button" @click="openProfileEditor">{{ t('configure') }}</button>
        </div>
      </div>
      <p v-if="monitoring || snapshot" role="status">
        <template v-if="monitoring && !visible">{{ t('pausedHidden') }}</template>
        <template v-else-if="!monitoring">{{ t('paused') }}</template>
        <template v-else-if="pending">{{ t('loading') }}</template>
        <template v-else-if="error">{{ t('retrying') }}</template>
        <template v-else>{{ t('autoRefresh', { seconds: refreshIntervalSeconds }) }}</template>
      </p>
      <p v-if="storageIssue" role="alert">{{ t('storageIssue') }}</p>
      <p v-if="error" id="read-error" role="alert">
        {{ t(`errors.${error.code}`, { status: error.status }) }}
      </p>
    </form>

    <RecorderSettingsDialog ref="profileDialog" :address="address" :profile="selectedProfile"
      :is-demo="isDemo" :storage-issue="storageIssue" @save="saveProfile" @remove="deleteProfile" />

    <ChannelReadings v-if="snapshot" :snapshot="snapshot" :stale="!!error" />
    <LiveChart :key="selectedId" :history="history" :seconds="periodSeconds" :recorder="selectedProfile"
      @collapse="saveCollapsedChannels" />
    </div>
    <ArchiveView v-show="view === 'archive'" :demo-origin="demo.origin" :recorders="archiveRecorders" :default-recorder="archiveDefaultRecorder"
      @collapse="saveCollapsedChannels" />
  </main>
</template>
