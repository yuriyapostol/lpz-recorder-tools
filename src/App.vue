<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { readLiveChannels } from './api/adapters/lpz-live'
import { RecorderError } from './api/recorder-error'
import { parseRecorderOrigin } from './api/recorder-origin'
import { createFetchJson } from './api/transports/fetch-json'
import type { LiveChannel } from './core/channels/live-channel'

interface Snapshot {
  origin: string
  receivedAt: Date
  channels: LiveChannel[]
}

const { t, locale } = useI18n()
const readJson = createFetchJson()
const address = ref('')
const pending = ref(false)
const snapshot = shallowRef<Snapshot>()
const error = shallowRef<RecorderError>()
let activeRequest: AbortController | undefined

const addressInvalid = computed(() => error.value?.code === 'invalidAddress')
const receivedTime = computed(() =>
  snapshot.value
    ? new Intl.DateTimeFormat(locale.value, { dateStyle: 'short', timeStyle: 'medium' })
        .format(snapshot.value.receivedAt)
    : '',
)

watchEffect(() => {
  document.documentElement.lang = locale.value
})

onUnmounted(() => activeRequest?.abort())

async function refresh() {
  if (pending.value) return
  error.value = undefined

  let origin: URL
  try {
    origin = parseRecorderOrigin(address.value)
  } catch (failure) {
    if (failure instanceof RecorderError) {
      error.value = failure
      return
    }
    throw failure
  }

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
