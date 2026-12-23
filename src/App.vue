<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ChannelReadings from './ChannelReadings.vue'
import { readLiveChannels } from './api/adapters/lpz-live'
import { RecorderError } from './api/recorder-error'
import { parseRecorderOrigin } from './api/recorder-origin'
import { createFetchJson } from './api/transports/fetch-json'
import { simulateReadings } from './core/channels/demo'
import type { LiveChannel } from './core/channels/live-channel'
import { createLivePolling, liveIntervalSeconds } from './core/channels/live-polling'
import {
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
const demo = { id: 'demo', name: '', origin: new URL('demo/', document.baseURI).href }

const readJson = createFetchJson()
const profiles = shallowRef<RecorderProfile[]>([])
const selectedId = ref('')
const address = ref('')
const isDemo = computed(() => address.value.trim() === demo.origin)
const showOptions = ref(false)
const activeIndex = ref(-1)
const recorderInput = ref<HTMLInputElement>()
const pending = ref(false)
const monitoring = ref(false)
const visible = ref(!document.hidden)
const snapshot = shallowRef<Snapshot>()
const error = shallowRef<RecorderError>()
const storageIssue = ref(false)
const profileDialog = ref<HTMLDialogElement>()
const draftName = ref('')
const draftAddress = ref('')
const draftInterval = ref<number | string>(liveIntervalSeconds)
const draftIntervalInvalid = ref(false)
const draftInvalid = ref(false)
let activeOrigin: URL | undefined

try {
  const saved = loadRecorderPreferences(window.localStorage, demo)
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
const selectedProfile = computed(() => profiles.value.find((profile) => profile.id === selectedId.value))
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
  polling.stop()
}

function clearReadings() {
  stopMonitoring()
  activeOrigin = undefined
  snapshot.value = undefined
  error.value = undefined
}

const options = computed(() => [{ ...demo, name: t('demo') }, ...orderedProfiles.value])

function closeOptions() {
  showOptions.value = false
  activeIndex.value = -1
}

function toggleOptions() {
  recorderInput.value?.focus()
  if (showOptions.value) closeOptions()
  else showOptions.value = true
}

function acceptOption(event: KeyboardEvent) {
  if (activeIndex.value < 0) return
  event.preventDefault()
  chooseOption(activeIndex.value)
}

function moveOption(step: number) {
  showOptions.value = true
  const count = options.value.length
  activeIndex.value = activeIndex.value < 0
    ? (step > 0 ? 0 : count - 1)
    : (activeIndex.value + step + count) % count
  document.getElementById(`recorder-${activeIndex.value}`)?.scrollIntoView({ block: 'nearest' })
}

function updateAddress(value: string, profile = options.value.find(item => {
  if (item.origin === value.trim()) return true
  if (item.id === demo.id) return false
  try { return item.origin === parseRecorderOrigin(value).origin } catch { return false }
})) {
  if (value !== address.value) clearReadings()
  address.value = value
  const id = profile?.id ?? ''
  if (selectedId.value !== id) {
    selectedId.value = id
    withStorage((storage) => storeRecorderSelection(storage, id))
  }
  closeOptions()
}

function chooseOption(index: number) {
  const profile = options.value[index]
  updateAddress(profile.origin, profile)
  recorderInput.value?.focus()
}

function openProfileEditor() {
  draftName.value = selectedProfile.value?.name ?? ''
  draftAddress.value = address.value
  draftInterval.value = refreshIntervalSeconds.value
  draftIntervalInvalid.value = false
  draftInvalid.value = false
  storageIssue.value = false
  profileDialog.value?.showModal()
}

function saveProfile() {
  draftInvalid.value = false
  draftIntervalInvalid.value = !isValidRefreshInterval(draftInterval.value)
  if (draftIntervalInvalid.value) return
  let origin: URL
  try {
    origin = parseRecorderOrigin(draftAddress.value)
  } catch (failure) {
    if (!(failure instanceof RecorderError)) throw failure
    draftInvalid.value = true
    return
  }

  const profile: RecorderProfile = {
    id: selectedId.value || crypto.randomUUID(),
    name: draftName.value.trim(),
    origin: origin.origin,
    refreshIntervalSeconds: Number(draftInterval.value),
  }
  if (!withStorage((storage) => storeRecorderProfile(storage, profile))) return

  profiles.value = [...profiles.value.filter((entry) => entry.id !== profile.id), profile]
  selectedId.value = profile.id
  address.value = profile.origin
  if (activeOrigin?.origin !== profile.origin) clearReadings()
  withStorage((storage) => storeRecorderSelection(storage, profile.id))
  profileDialog.value?.close()
}

function deleteProfile() {
  const profile = selectedProfile.value
  if (!profile || !window.confirm(t('confirmDelete', { name: profile.name || profile.origin }))) {
    return
  }
  if (!withStorage((storage) => removeRecorderProfile(storage, profile.id))) return
  profiles.value = profiles.value.filter((entry) => entry.id !== profile.id)
  updateAddress('')
  profileDialog.value?.close()
}

function toggleMonitoring() {
  closeOptions()
  if (monitoring.value) {
    stopMonitoring()
    return
  }

  let origin: URL
  try {
    origin = isDemo.value ? new URL(demo.origin) : parseRecorderOrigin(address.value)
  } catch (failure) {
    if (!(failure instanceof RecorderError)) throw failure
    error.value = failure
    return
  }
  error.value = undefined
  activeOrigin = origin
  monitoring.value = true
  polling.start()
}

async function readCurrent(signal: AbortSignal): Promise<boolean> {
  const origin = activeOrigin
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
    error.value = undefined
    return true
  } catch (failure) {
    if (!signal.aborted) {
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
    <h1>LPZ Recorder Tools</h1>
    <div class="languages" role="group" :aria-label="t('language')">
      <template v-for="(label, code) in languages" :key="code">
        <span v-if="locale === code" aria-current="true">{{ label }}</span>
        <button v-else type="button" @click="locale = code">{{ label }}</button>
      </template>
    </div>
  </header>

  <main>
    <form @submit.prevent="toggleMonitoring">
      <span id="recorder-label">{{ t('recorder') }}</span>
      <div class="row">
        <div class="recorder-picker">
          <input
            id="recorder-address"
            ref="recorderInput"
            :value="address"
            role="combobox"
            aria-labelledby="recorder-label"
            aria-controls="recorders"
            :aria-expanded="showOptions"
            :aria-activedescendant="activeIndex >= 0 ? 'recorder-' + activeIndex : undefined"
            :aria-invalid="addressInvalid || undefined"
            :aria-describedby="addressInvalid ? 'read-error' : undefined"
            inputmode="url"
            autocomplete="off"
            spellcheck="false"
            placeholder="http://recorder.local"
            @input="updateAddress(($event.target as HTMLInputElement).value)"
            @click="showOptions = true"
            @blur="closeOptions"
            @keydown.down.prevent="moveOption(1)"
            @keydown.up.prevent="moveOption(-1)"
            @keydown.esc="closeOptions"
            @keydown.enter="acceptOption"
          />
          <button
            type="button"
            tabindex="-1"
            :aria-label="t('recorder')"
            :aria-expanded="showOptions"
            @mousedown.prevent
            @click="toggleOptions"
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M7 10h10l-5 5z" />
            </svg>
          </button>
          <ul v-show="showOptions" id="recorders" role="listbox" :aria-label="t('recorder')">
            <li
              v-for="(item, index) in options"
              :id="'recorder-' + index"
              :key="item.id"
              role="option"
              :aria-selected="item.id === selectedId"
              :class="{ active: index === activeIndex }"
              @mousedown.prevent
              @click="chooseOption(index)"
            >
              <strong v-if="item.name">{{ item.name }} — </strong>{{ item.origin }}
            </li>
          </ul>
        </div>
        <button type="submit" :disabled="!monitoring && !address.trim()">
          {{ monitoring ? t('pause') : snapshot ? t('resume') : t('connect') }}
        </button>
        <button type="button" :disabled="isDemo" @click="openProfileEditor">{{ selectedProfile ? t('edit') : t('save') }}</button>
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
        <h2 id="profile-editor-title">{{ selectedProfile ? t('editRecorder') : t('saveRecorder') }}</h2>
        <div>
          <label for="profile-address">{{ t('address') }}</label>
          <input
            id="profile-address"
            v-model="draftAddress"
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
        <p v-if="storageIssue" role="alert">{{ t('storageIssue') }}</p>
        <div class="row">
          <button v-if="selectedProfile" type="button" @click="deleteProfile">{{ t('remove') }}</button>
          <button type="button" @click="profileDialog?.close()">{{ t('cancel') }}</button>
          <button type="submit" :disabled="!draftAddress.trim()">{{ t('save') }}</button>
        </div>
      </form>
    </dialog>

    <ChannelReadings v-if="snapshot" :snapshot="snapshot" :stale="!!error" />
  </main>
</template>
