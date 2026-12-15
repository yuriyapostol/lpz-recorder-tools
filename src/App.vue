<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { readLiveChannels } from './api/adapters/lpz-live'
import { RecorderError } from './api/recorder-error'
import { parseRecorderOrigin } from './api/recorder-origin'
import { createFetchJson } from './api/transports/fetch-json'
import type { LiveChannel } from './core/channels/live-channel'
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
const profileName = ref('')
const address = ref('')
const pending = ref(false)
const snapshot = shallowRef<Snapshot>()
const error = shallowRef<RecorderError>()
const storageIssue = ref(false)
let activeRequest: AbortController | undefined

try {
  const saved = loadRecorderPreferences(window.localStorage)
  profiles.value = saved.profiles
  selectedId.value = saved.selected?.id ?? ''
  profileName.value = saved.selected?.name ?? ''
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

onUnmounted(() => activeRequest?.abort())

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

function readOrigin() {
  error.value = undefined
  try {
    return parseRecorderOrigin(address.value)
  } catch (failure) {
    if (failure instanceof RecorderError) {
      error.value = failure
      return
    }
    throw failure
  }
}

function selectProfile(id: string) {
  if (pending.value || id === selectedId.value) return

  const profile = profiles.value.find((entry) => entry.id === id)
  selectedId.value = profile?.id ?? ''
  address.value = profile?.origin ?? ''
  profileName.value = profile?.name ?? ''
  snapshot.value = undefined
  error.value = undefined
  withStorage((storage) => storeRecorderSelection(storage, selectedId.value))
}

function saveProfile() {
  if (pending.value) return
  const origin = readOrigin()
  if (!origin) return

  const profile: RecorderProfile = {
    id: selectedId.value || crypto.randomUUID(),
    name: profileName.value.trim(),
    origin: origin.origin,
  }
  if (!withStorage((storage) => storeRecorderProfile(storage, profile))) return

  profiles.value = [...profiles.value.filter((entry) => entry.id !== profile.id), profile]
  selectedId.value = profile.id
  profileName.value = profile.name
  address.value = profile.origin
  if (snapshot.value?.origin !== profile.origin) snapshot.value = undefined
  withStorage((storage) => storeRecorderSelection(storage, profile.id))
}

function deleteProfile() {
  if (pending.value) return
  const profile = profiles.value.find((entry) => entry.id === selectedId.value)
  if (!profile || !window.confirm(t('confirmDelete', { name: profile.name || profile.origin }))) {
    return
  }
  if (!withStorage((storage) => removeRecorderProfile(storage, profile.id))) return
  profiles.value = profiles.value.filter((entry) => entry.id !== profile.id)
  selectProfile('')
}

async function refresh() {
  if (pending.value) return
  const origin = readOrigin()
  if (!origin) return

  if (snapshot.value?.origin !== origin.origin) snapshot.value = undefined

  const request = new AbortController()
  activeRequest = request
  pending.value = true
  try {
    const channels = await readLiveChannels(origin, readJson, request.signal)
    snapshot.value = { channels, origin: origin.origin, receivedAt: new Date() }
  } catch (failure) {
    if (!request.signal.aborted) {
      error.value = failure instanceof RecorderError ? failure : new RecorderError('network')
    }
  } finally {
    pending.value = false
    activeRequest = undefined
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

    <form class="panel connection-panel" @submit.prevent="refresh">
      <div class="profile-controls">
        <div class="profile-field">
          <label for="recorder-profile">{{ t('profile') }}</label>
          <select
            id="recorder-profile"
            :value="selectedId"
            :disabled="pending"
            @change="selectProfile(($event.target as HTMLSelectElement).value)"
          >
            <option value="">{{ t('newProfile') }}</option>
            <option v-for="profile in orderedProfiles" :key="profile.id" :value="profile.id">
              {{ profile.name || profile.origin }}
            </option>
          </select>
        </div>
        <div class="profile-field">
          <label for="profile-name">{{ t('profileName') }}</label>
          <input id="profile-name" v-model="profileName" type="text" maxlength="100" :disabled="pending" />
        </div>
      </div>
      <label for="recorder-address">{{ t('address') }}</label>
      <div class="address-controls">
        <input
          id="recorder-address"
          v-model="address"
          type="text"
          inputmode="url"
          autocomplete="off"
          spellcheck="false"
          placeholder="http://recorder.local"
          :aria-invalid="addressInvalid || undefined"
          :aria-describedby="addressInvalid ? 'address-hint read-error' : 'address-hint'"
          :disabled="pending"
          @input="error = undefined"
        />
        <button class="primary-button" type="submit" :disabled="pending || !address.trim()">
          {{ pending ? t('loading') : snapshot ? t('refresh') : t('connect') }}
        </button>
      </div>
      <p id="address-hint" class="muted mt-2">{{ t('addressHint') }}</p>
      <div class="profile-actions">
        <button
          class="secondary-button"
          type="button"
          :disabled="pending || !address.trim()"
          @click="saveProfile"
        >
          {{ t('saveProfile') }}
        </button>
        <button
          v-if="selectedId"
          class="secondary-button delete-button"
          type="button"
          :disabled="pending"
          @click="deleteProfile"
        >
          {{ t('deleteProfile') }}
        </button>
      </div>
      <p v-if="storageIssue" class="read-error mt-4" role="status">{{ t('storageIssue') }}</p>
      <p v-if="error" id="read-error" class="read-error mt-4" role="alert">
        {{ t(`errors.${error.code}`, { status: error.status }) }}
      </p>
    </form>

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
