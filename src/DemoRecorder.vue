<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import DateTimeInput from './DateTimeInput.vue'
import Select from './Select.vue'
import { demoArchive } from './api/adapters/demo-archive'
import { RecorderError } from './api/recorder-error'
import { demoChannels, demoDevice, simulateReadings } from './core/channels/demo'
import { downloadBlob } from './exporters/download'
import { storeInterfaceLanguage, type InterfaceLanguage } from './storage/recorder-preferences'

const props = defineProps<{ archivePage: boolean }>()
const { t, locale } = useI18n()
const origin = new URL(props.archivePage ? '../' : './', window.location.href)
const archiveUrl = new URL('archive/', origin).href
const jsonUrl = new URL('json', origin).href
const appUrl = new URL('../', origin).href
const now = ref(Date.now())
const time = computed(() => new Intl.DateTimeFormat(locale.value, {
  dateStyle: 'short', timeStyle: 'medium', timeZone: 'UTC',
}).format(now.value))
const channels = computed(() => simulateReadings(demoChannels, now.value))
const from = ref(new Date(now.value - 15 * 60_000).toISOString().slice(0, 19))
const to = ref(new Date(now.value).toISOString().slice(0, 19))
const fileSystem = window as Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string
    types: { description: string; accept: Record<string, string[]> }[]
  }) => Promise<FileSystemFileHandle>
}
const busy = ref(false)
const error = ref('')
const savedName = ref('')
let timer: ReturnType<typeof setInterval> | undefined
let operation: AbortController | undefined

watchEffect(() => {
  document.documentElement.lang = locale.value
  document.title = props.archivePage ? `${t('archive.heading')} · ${t('demo')}` : t('demo')
})

function useLanguage(language: InterfaceLanguage) {
  locale.value = language
  try { storeInterfaceLanguage(localStorage, language) } catch { /* Storage is optional. */ }
}

onMounted(() => {
  if (!props.archivePage) timer = setInterval(() => { now.value = Date.now() }, 1000)
})
onUnmounted(() => {
  clearInterval(timer)
  operation?.abort()
})

async function saveArchive() {
  if (busy.value) return
  const controller = new AbortController()
  operation = controller
  busy.value = true
  error.value = savedName.value = ''
  try {
    const request = demoArchive(from.value, to.value)
    if (fileSystem.showSaveFilePicker) {
      const file = await fileSystem.showSaveFilePicker({
        suggestedName: request.name,
        types: [{ description: 'LPR', accept: { 'application/octet-stream': ['.lpr'] } }],
      })
      await request.write(() => file.createWritable(), controller.signal)
      savedName.value = file.name
    } else {
      downloadBlob(await request.read(controller.signal), request.name)
    }
  } catch (failure) {
    if (failure instanceof DOMException && failure.name === 'AbortError') return
    error.value = failure instanceof RecorderError ? `errors.${failure.code}` : 'archive.readFailed'
  } finally {
    operation = undefined
    busy.value = false
  }
}
</script>

<template>
  <header class="row">
    <div>
      <h1>{{ t('demo') }}</h1>
      <p>{{ demoDevice.deviceName }}</p>
    </div>
    <div class="header-switch">
      <a :href="appUrl">LPZ Recorder Tools</a>
      <Select :model-value="locale" :label="t('language')" @update:model-value="useLanguage($event === 'en' ? 'en' : 'uk')">
        <option value="uk">UA</option>
        <option value="en">EN</option>
      </Select>
    </div>
  </header>
  <main class="demo-main">
    <nav class="header-switch" :aria-label="t('workspace')">
      <a :href="origin.href" :aria-current="!archivePage ? 'page' : undefined">{{ t('liveView') }}</a>
      <a :href="archiveUrl" :aria-current="archivePage ? 'page' : undefined">{{ t('archive.heading') }}</a>
      <a :href="jsonUrl">JSON</a>
    </nav>
    <form v-if="archivePage" class="demo-archive" @submit.prevent="saveArchive">
      <p>{{ t('archive.demoClock') }}</p>
      <fieldset :disabled="busy">
        <DateTimeInput v-model="from" :label="t('archive.from')" />
        <DateTimeInput v-model="to" :label="t('archive.to')" />
        <button type="submit">{{ t('archive.diskMode') }}</button>
      </fieldset>
      <p v-if="busy" role="status">{{ t('loading') }}</p>
      <p v-if="savedName" role="status">{{ t('archive.saved', { name: savedName }) }}</p>
      <p v-if="error" role="alert">{{ t(error) }}</p>
    </form>
    <template v-else>
      <p><time :datetime="new Date(now).toISOString()">{{ time }} UTC</time></p>
      <table>
        <thead><tr><th scope="col">{{ t('name') }}</th><th scope="col">{{ t('value') }}</th><th scope="col">{{ t('unit') }}</th></tr></thead>
        <tbody>
          <tr v-for="channel in channels" :key="channel.number">
            <th scope="row">{{ channel.number }}. {{ channel.name }}</th>
            <td>{{ channel.value }}</td>
            <td>{{ channel.unit }}</td>
          </tr>
        </tbody>
      </table>
    </template>
  </main>
</template>

<style scoped>
.demo-main, fieldset { display: grid; gap: 1rem; }
.demo-archive { max-inline-size: 30rem; }
fieldset { margin: 0; padding: 0; border: 0; min-inline-size: 0; }
table { width: 100%; border-collapse: collapse; text-align: start; }
th, td { padding: .5rem; border-bottom: 1px solid var(--line); }
th { text-align: start; }
td, time { font-variant-numeric: tabular-nums; }
</style>
