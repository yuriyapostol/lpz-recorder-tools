<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { readLiveChannels } from './api/adapters/lpz-live'
import { RecorderError } from './api/recorder-error'
import { parseRecorderOrigin } from './api/recorder-origin'
import { createFetchJson } from './api/transports/fetch-json'
import type { LiveChannel } from './core/channels/live-channel'
import { createLivePolling, liveIntervalSeconds } from './core/channels/live-polling'
import {
  loadRecorderPreferences,
  removeRecorderProfile,
  storeInterfaceLanguage,
  storeRecorderProfile,
  storeRecorderSelection,
} from './storage/recorder-preferences'
import type { RecorderProfile } from './storage/recorder-preferences'

interface Snapshot {
  origin: string
  receivedAt: Date
  channels: LiveChannel[]
}

const { t, locale } = useI18n()
const readJson = createFetchJson()
const profiles = shallowRef<RecorderProfile[]>([])
const selectedId = ref('')
const address = ref('')
const pending = ref(false)
const monitoring = ref(false)
const visible = ref(!document.hidden)
const snapshot = shallowRef<Snapshot>()
const error = shallowRef<RecorderError>()
const storageIssue = ref(false)
const profileDialog = ref<HTMLDialogElement>()
const draftName = ref('')
const draftAddress = ref('')
const draftInvalid = ref(false)
let activeOrigin: URL | undefined
const polling = createLivePolling(readCurrent, () => visible.value)

try {
  const saved = loadRecorderPreferences(window.localStorage)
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
const addressInvalid = computed(() => error.value?.code === 'invalidAddress')
const receivedTime = computed(() =>
  snapshot.value
    ? new Intl.DateTimeFormat(locale.value, { dateStyle: 'short', timeStyle: 'medium' })
        .format(snapshot.value.receivedAt)
    : '',
)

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

function selectProfile(id: string) {
  if (id === selectedId.value) return

  stopMonitoring()
  const profile = profiles.value.find((entry) => entry.id === id)
  selectedId.value = profile?.id ?? ''
  address.value = profile?.origin ?? ''
  snapshot.value = undefined
  error.value = undefined
  withStorage((storage) => storeRecorderSelection(storage, selectedId.value))
}

function openProfileEditor() {
  draftName.value = selectedProfile.value?.name ?? ''
  draftAddress.value = address.value
  draftInvalid.value = false
  storageIssue.value = false
  profileDialog.value?.showModal()
}

function saveProfile() {
  draftInvalid.value = false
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
  }
  if (!withStorage((storage) => storeRecorderProfile(storage, profile))) return

  profiles.value = [...profiles.value.filter((entry) => entry.id !== profile.id), profile]
  selectedId.value = profile.id
  address.value = profile.origin
  if (activeOrigin?.origin !== profile.origin) {
    stopMonitoring()
    snapshot.value = undefined
    error.value = undefined
  }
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
  selectProfile('')
  profileDialog.value?.close()
}

function toggleMonitoring() {
  if (monitoring.value) {
    stopMonitoring()
    return
  }

  let origin: URL
  try {
    origin = parseRecorderOrigin(address.value)
  } catch (failure) {
    if (!(failure instanceof RecorderError)) throw failure
    error.value = failure
    return
  }
  if (snapshot.value?.origin !== origin.origin) snapshot.value = undefined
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
    snapshot.value = { channels, origin: origin.origin, receivedAt: new Date() }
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
  <header class="topbar">
    <div class="frame topbar-content">
      <span class="wordmark"><strong>LPZ</strong> Recorder Tools</span>
      <div class="language-switch" role="group" :aria-label="t('language')">
        <button type="button" :aria-pressed="locale === 'uk'" @click="locale = 'uk'">UA</button>
        <button type="button" :aria-pressed="locale === 'en'" @click="locale = 'en'">EN</button>
      </div>
    </div>
  </header>

  <main class="frame workspace">
    <h1>{{ t('title') }}</h1>

    <form class="panel connection-panel" @submit.prevent="toggleMonitoring">
      <div v-if="profiles.length" class="recorder-field">
        <label for="recorder-profile">{{ t('profile') }}</label>
        <select
          id="recorder-profile"
          :value="selectedId"
          @change="selectProfile(($event.target as HTMLSelectElement).value)"
        >
          <option value="">{{ t('newProfile') }}</option>
          <option v-for="profile in orderedProfiles" :key="profile.id" :value="profile.id">
            {{ profile.name || profile.origin }}
          </option>
        </select>
      </div>
      <label v-if="!selectedProfile" for="recorder-address">{{ t('address') }}</label>
      <div class="address-controls">
        <span v-if="selectedProfile" class="selected-address">{{ selectedProfile.origin }}</span>
        <input
          v-else
          id="recorder-address"
          v-model="address"
          type="text"
          inputmode="url"
          autocomplete="off"
          spellcheck="false"
          placeholder="http://recorder.local"
          :aria-invalid="addressInvalid || undefined"
          :aria-describedby="addressInvalid ? 'address-hint read-error' : 'address-hint'"
          :readonly="monitoring"
          @input="error = undefined"
        />
        <button class="primary-button" type="submit" :disabled="!monitoring && !address.trim()">
          {{ monitoring ? t('pause') : snapshot ? t('resume') : t('connect') }}
        </button>
      </div>
      <div class="connection-footer">
        <p id="address-hint" class="muted" role="status">
          <template v-if="monitoring && !visible">{{ t('pausedHidden') }}</template>
          <template v-else-if="monitoring && error">{{ t('retrying') }}</template>
          <template v-else-if="monitoring">{{ t('autoRefresh', { seconds: liveIntervalSeconds }) }}</template>
          <template v-else-if="snapshot">{{ t('paused') }}</template>
          <template v-else-if="!selectedProfile">{{ t('addressHint') }}</template>
        </p>
        <button class="text-button" type="button" @click="openProfileEditor">
          {{ selectedProfile ? t('editProfile') : t('addProfile') }}
        </button>
      </div>
      <p v-if="storageIssue" class="read-error mt-4" role="status">{{ t('storageIssue') }}</p>
      <p v-if="error" id="read-error" class="read-error mt-4" role="alert">
        {{ t(`errors.${error.code}`, { status: error.status }) }}
      </p>
    </form>

    <dialog ref="profileDialog" class="profile-dialog" aria-labelledby="profile-editor-title">
      <form class="profile-editor" @submit.prevent="saveProfile">
        <h2 id="profile-editor-title">{{ selectedProfile ? t('editProfile') : t('addProfile') }}</h2>
        <div class="recorder-field">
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
          <p v-if="draftInvalid" id="profile-address-error" class="read-error mt-2" role="alert">
            {{ t('errors.invalidAddress') }}
          </p>
        </div>
        <div class="recorder-field">
          <label for="profile-name">{{ t('profileName') }}</label>
          <input id="profile-name" v-model="draftName" type="text" maxlength="100" />
        </div>
        <p v-if="storageIssue" class="read-error" role="status">{{ t('storageIssue') }}</p>
        <div class="dialog-actions">
          <button v-if="selectedProfile" class="text-button delete-button" type="button" @click="deleteProfile">
            {{ t('deleteProfile') }}
          </button>
          <button class="secondary-button" type="button" @click="profileDialog?.close()">{{ t('cancel') }}</button>
          <button class="primary-button" type="submit" :disabled="!draftAddress.trim()">{{ t('saveProfile') }}</button>
        </div>
      </form>
    </dialog>

    <section class="panel readings-panel mt-5" aria-labelledby="channel-heading">
      <div class="readings-header">
        <h2 id="channel-heading">
          {{ t('channels') }}
          <span v-if="snapshot" class="channel-count">{{ snapshot.channels.length }}</span>
        </h2>
        <div class="reading-status" role="status">
          <span v-if="pending">{{ t('loading') }}</span>
          <template v-else-if="snapshot">
            <span class="source">{{ snapshot.origin }}</span>
            <time :datetime="snapshot.receivedAt.toISOString()">
              {{ t('lastRead', { time: receivedTime }) }}
            </time>
          </template>
        </div>
      </div>

      <p v-if="error && snapshot" class="stale-notice">{{ t('stale') }}</p>
      <div v-if="snapshot?.channels.length" class="table-wrap">
        <table :aria-label="t('channels')">
          <thead>
            <tr>
              <th scope="col">{{ t('number') }}</th>
              <th scope="col">{{ t('name') }}</th>
              <th scope="col">{{ t('value') }}</th>
              <th scope="col">{{ t('unit') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(channel, rowIndex) in snapshot.channels" :key="rowIndex">
              <td class="channel-number">{{ channel.number || '—' }}</td>
              <th scope="row">{{ channel.name || '—' }}</th>
              <td class="channel-value">{{ channel.value || '—' }}</td>
              <td class="channel-unit">{{ channel.unit || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="empty-state">
        {{ pending ? t('loading') : snapshot ? t('empty') : t('initial') }}
      </p>
    </section>
  </main>
</template>
