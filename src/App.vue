<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ArchiveView from './ArchiveView.vue'
import ChannelReadings from './ChannelReadings.vue'
import LiveChart from './LiveChart.vue'
import RecorderPicker from './RecorderPicker.vue'
import { readLiveChannels } from './api/adapters/lpz-live'
import { RecorderError } from './api/recorder-error'
import { parseRecorderOrigin } from './api/recorder-origin'
import { createFetchJson } from './api/transports/fetch-json'
import { createLiveHistory, periodsInMinutes } from './core/channels/live-history'
import { simulateReadings } from './core/channels/demo'
import type { LiveChannel } from './core/channels/live-channel'
import { createLivePolling, liveIntervalSeconds } from './core/channels/live-polling'
import {
  defaultPeriodMinutes,
  type DisplayPeriod,
  loadDemoProfile,
  storeDemoProfile,
  loadRecorderPreferences,
  isValidRefreshInterval,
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
const recorderPicker = ref<InstanceType<typeof RecorderPicker>>()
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
const profileDialog = ref<HTMLDialogElement>()
const draftName = ref('')
const draftAddress = ref('')
const draftPeriod = ref<DisplayPeriod>(defaultPeriodMinutes)
const draftInterval = ref<number | string>(liveIntervalSeconds)
const draftIntervalInvalid = ref(false)
const draftInvalid = ref(false)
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
const archiveDefaultRecorder = computed(() => {
  if (isDemo.value) return ''
  if (activeOrigin.value) return activeOrigin.value.origin
  try { return parseRecorderOrigin(address.value).origin } catch { return '' }
})
const archiveRecorders = computed(() => {
  const preferred = archiveDefaultRecorder.value
  const byOrigin = new Map(orderedProfiles.value.map(profile => [profile.origin, profile]))
  if (preferred && !byOrigin.has(preferred)) return [{ origin: preferred, name: '' }, ...byOrigin.values()]
  return [...byOrigin.values()]
})
const selectedProfile = computed(() => isDemo.value ? demo.value : profiles.value.find(profile => profile.id === selectedId.value))
const periodMinutes = computed(() => selectedProfile.value?.periodMinutes ?? defaultPeriodMinutes)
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

const options = computed(() => [{ ...demo.value, name: demo.value.name || t('demo') }, ...orderedProfiles.value])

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
  draftName.value = selectedProfile.value?.name ?? ''
  draftAddress.value = address.value
  draftInterval.value = refreshIntervalSeconds.value
  draftPeriod.value = periodMinutes.value
  draftIntervalInvalid.value = false
  draftInvalid.value = false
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

function saveProfile() {
  draftInvalid.value = false
  draftIntervalInvalid.value = !isValidRefreshInterval(draftInterval.value)
  if (draftIntervalInvalid.value) return
  const settings = {
    name: draftName.value.trim(),
    refreshIntervalSeconds: Number(draftInterval.value),
    periodMinutes: draftPeriod.value,
  }
  if (isDemo.value) {
    const profile = { ...demo.value, ...settings }
    if (!withStorage(storage => storeDemoProfile(storage, profile))) return
    demo.value = profile
    profileDialog.value?.close()
    return
  }
  let origin: URL
  try {
    origin = parseRecorderOrigin(draftAddress.value)
  } catch (failure) {
    if (!(failure instanceof RecorderError)) throw failure
    draftInvalid.value = true
    return
  }

  const profile: RecorderProfile = {
    id: selectedProfile.value?.id ?? profiles.value.find(item => item.origin === origin.origin)?.id ?? crypto.randomUUID(),
    ...settings,
    origin: origin.origin,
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
  recorderPicker.value?.close()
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
      <label for="recorder-address">{{ t('recorder') }}</label>
      <div class="row">
        <RecorderPicker id="recorder-address" ref="recorderPicker" :value="address" :options="options"
          :selected-id="selectedId"
          :invalid="addressInvalid" :described-by="addressInvalid ? 'read-error' : undefined" @change="updateAddress" />
        <button type="submit" :disabled="!monitoring && !address.trim()">
          {{ monitoring ? t('pause') : snapshot ? t('resume') : t('connect') }}
        </button>
        <button type="button" @click="openProfileEditor">{{ t('configure') }}</button>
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

    <dialog ref="profileDialog" aria-labelledby="profile-editor-title">
      <form @submit.prevent="saveProfile">
        <h2 id="profile-editor-title">{{ t('recorderSettings') }}</h2>
        <div>
          <label for="profile-address">{{ t('address') }}</label>
          <input
            id="profile-address"
            v-model="draftAddress"
            :readonly="isDemo"
            type="text"
            inputmode="url"
            autocomplete="off"
            spellcheck="false"
            autofocus
            :aria-invalid="draftInvalid || undefined"
            :aria-describedby="draftInvalid ? 'profile-address-error' : undefined"
            @input="draftInvalid = false"
          />
          <p v-if="draftInvalid" id="profile-address-error" role="alert">
            {{ t('errors.invalidAddress') }}
          </p>
        </div>
        <div>
          <label for="profile-name">{{ t('recorderName') }}</label>
          <input id="profile-name" v-model="draftName" type="text" maxlength="100" />
        </div>
        <div>
          <label for="profile-interval">{{ t('refreshInterval') }}</label>
          <input
            id="profile-interval"
            v-model.number="draftInterval"
            type="number"
            min="1"
            max="86400"
            step="1"
            required
            :aria-invalid="draftIntervalInvalid || undefined"
            :aria-describedby="draftIntervalInvalid ? 'profile-interval-error' : undefined"
            @input="draftIntervalInvalid = false"
          />
          <p v-if="draftIntervalInvalid" id="profile-interval-error" role="alert">{{ t('invalidRefreshInterval') }}</p>
        </div>
        <label>{{ t('plot.period') }}
          <select id="profile-period" v-model="draftPeriod">
            <option v-for="period in periodsInMinutes" :key="period" :value="period">
              {{ t(`plot.periods.${period}`) }}
            </option>
          </select>
        </label>
        <p v-if="storageIssue" role="alert">{{ t('storageIssue') }}</p>
        <div class="row">
          <button v-if="selectedProfile && !isDemo" type="button" @click="deleteProfile">{{ t('remove') }}</button>
          <button type="button" @click="profileDialog?.close()">{{ t('cancel') }}</button>
          <button type="submit" :disabled="!draftAddress.trim()">{{ t('save') }}</button>
        </div>
      </form>
    </dialog>

    <ChannelReadings v-if="snapshot" :snapshot="snapshot" :stale="!!error" />
    <LiveChart :history="history" :minutes="periodMinutes" />
    </div>
    <ArchiveView v-show="view === 'archive'" :recorders="archiveRecorders" :default-recorder="archiveDefaultRecorder" />
  </main>
</template>
