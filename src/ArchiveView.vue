<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import ExportDialog from './ExportDialog.vue'
import RecorderPicker from './RecorderPicker.vue'
import SeriesPlot from './SeriesPlot.vue'
import { archiveRequest, archiveSizeLimit, createReadArchive, createWriteArchive } from './api/adapters/lpz-archive'
import { RecorderError } from './api/recorder-error'
import { parseRecorderOrigin } from './api/recorder-origin'
import { formatArchiveTime } from './core/archives/archive-time'
import { indexLprChannel } from './core/archives/lpr-channel'
import { archiveChannelCsv, archiveChannelJson } from './exporters/archive'
import { LprFormatError, parseLprArchive } from './parsers/lpr'
import type { LprArchive, LprBlock } from './parsers/lpr'

const props = defineProps<{
  recorders: readonly { origin: string; name: string }[]
  defaultRecorder: string
}>()
const { t } = useI18n()
const importDialog = ref<HTMLDialogElement>()
const recorderPicker = ref<InstanceType<typeof RecorderPicker>>()
const fileInput = ref<HTMLInputElement>()
const selectedRecorder = ref('')
const receiveMode = ref<'open' | 'disk'>('open')
const savedName = ref('')
const from = ref('')
const to = ref('')
const source = shallowRef<{ archive: LprArchive; name: string; blob: Blob; recorder?: string }>()
const revision = ref(0)
const selectedChannel = ref(0)
const page = ref(0)
const pageSize = 100
const dragDepth = ref(0)
const busy = ref(false)
const error = ref<{ key: string; status?: number }>()
const readArchive = createReadArchive()
const writeArchive = createWriteArchive()
const fileSystem = window as Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string
    types: { description: string; accept: Record<string, string[]> }[]
  }) => Promise<FileSystemFileHandle>
}
const canSaveToDisk = typeof fileSystem.showSaveFilePicker === 'function'
let operation: AbortController | undefined

const chain = computed(() => source.value?.archive.chains[selectedChannel.value] ?? [])
const channel = computed(() => {
  try { return indexLprChannel(chain.value) } catch { return undefined }
})
const exportFormats = computed(() => channel.value?.length && !channel.value.unsupported
  ? ['csv', 'json', 'lpr'] as const
  : ['lpr'] as const)
function channelName(blocks: readonly LprBlock[]) {
  const latest = blocks.at(-1)
  return latest?.channelName || String(latest?.channelId ?? '')
}
const channelLabel = computed(() => channelName(chain.value))
const steps = computed(() => [...new Set(chain.value.map(block => block.stepMicroseconds / 1_000_000))].join(' / '))
const extent = computed(() => {
  const blocks = source.value?.archive.blocks
  if (!blocks?.length) return undefined
  let from = blocks[0].startTimeMicroseconds
  let to = blocks[0].endTimeMicroseconds
  for (const item of blocks) {
    if (item.startTimeMicroseconds < from) from = item.startTimeMicroseconds
    if (item.endTimeMicroseconds > to) to = item.endTimeMicroseconds
  }
  return { from: formatArchiveTime(from), to: formatArchiveTime(to) }
})
const pageCount = computed(() => Math.ceil((channel.value?.length ?? 0) / pageSize))
const pageRows = computed(() => {
  const indexed = channel.value
  if (!indexed) return []
  const rows = []
  for (let index = page.value * pageSize; index < Math.min(indexed.length, (page.value + 1) * pageSize); index++) {
    const row = indexed.at(index)
    if (row) rows.push(row)
  }
  return rows
})
const points = computed(() => {
  const indexed = channel.value
  return {
    length: indexed?.length ?? 0,
    at(index: number) {
      const interval = indexed?.at(index)
      if (interval) return {
        time: Number(interval.startTimeMicroseconds) / 1000,
        end: Number(interval.endTimeMicroseconds) / 1000,
        value: interval.value,
        unit: interval.unit,
      }
    },
  }
})

function formatPlotTime(time: number) {
  return formatArchiveTime(BigInt(Math.round(time * 1000)))
}

function archiveError(failure: unknown) {
  if (failure instanceof RecorderError) {
    const key = failure.code === 'invalidResponse' ? 'archive.invalidFile' : `errors.${failure.code}`
    return { key, status: failure.status }
  }
  return { key: failure instanceof LprFormatError ? 'archive.invalidFile' : 'archive.readFailed' }
}

async function runImport(read: (signal: AbortSignal) => Promise<void>) {
  if (busy.value) return
  const controller = new AbortController()
  operation = controller
  busy.value = true
  error.value = undefined
  savedName.value = ''
  try {
    await read(controller.signal)
  } catch (failure) {
    if (!controller.signal.aborted && !(failure instanceof DOMException && failure.name === 'AbortError')) {
      error.value = archiveError(failure)
    }
  } finally {
    if (operation === controller) {
      operation = undefined
      busy.value = false
    }
  }
}

async function openArchive(blob: Blob, name: string, signal: AbortSignal, recorder?: string) {
  signal.throwIfAborted()
  if (blob.size > archiveSizeLimit) throw new RecorderError('archiveTooLarge')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  signal.throwIfAborted()
  const archive = parseLprArchive(bytes)
  selectedChannel.value = 0
  page.value = 0
  revision.value++
  source.value = { archive, name, blob, recorder }
  if (recorder) importDialog.value?.close()
}

onUnmounted(() => operation?.abort())

function showRemoteImport() {
  if (busy.value) return
  error.value = undefined
  selectedRecorder.value = props.defaultRecorder || props.recorders[0]?.origin || ''
  importDialog.value?.showModal()
}

function closeImport() {
  operation?.abort()
  error.value = undefined
  importDialog.value?.close()
}

function submitRemote() {
  recorderPicker.value?.close()
  const address = selectedRecorder.value.trim()
  if (!address) return
  const start = from.value, end = to.value
  const label = props.recorders.find(recorder => recorder.origin === address)?.name || address
  void runImport(async (signal) => {
    const origin = parseRecorderOrigin(address)
    if (receiveMode.value === 'disk' && fileSystem.showSaveFilePicker) {
      const { url, name } = archiveRequest(origin, start, end)
      const file = await fileSystem.showSaveFilePicker({
        suggestedName: name,
        types: [{ description: 'LPR', accept: { 'application/octet-stream': ['.lpr'] } }],
      })
      signal.throwIfAborted()
      await writeArchive(url, () => file.createWritable(), signal)
      savedName.value = file.name
      importDialog.value?.close()
    } else {
      const { blob, name } = await readArchive(origin, start, end, signal)
      await openArchive(blob, name, signal, label)
    }
  })
}

function openFile(file?: File) {
  if (file) void runImport((signal) => openArchive(file, file.name, signal))
}

function onFileSelected(event: Event) {
  const input = event.target as HTMLInputElement
  openFile(input.files?.[0])
  input.value = ''
}

function onDragEnter(event: DragEvent) {
  if (event.dataTransfer?.types.includes('Files')) dragDepth.value++
}

function onDrop(event: DragEvent) {
  dragDepth.value = 0
  openFile(event.dataTransfer?.files[0])
}

function exportArchive(format: 'csv' | 'json' | 'lpr', separator: ',' | ';') {
  if (!source.value) return
  if (format === 'lpr') return { blob: source.value.blob, name: source.value.name }
  const channel = chain.value[0]
  if (!channel) return
  const name = source.value.name.replace(/\.lpr$/i, '')
  const blob = format === 'csv' ? archiveChannelCsv(chain.value, separator) : archiveChannelJson(chain.value)
  return { blob, name: `${name}-${channel.channelId}.${format}` }
}
</script>

<template>
  <section aria-labelledby="archive-heading" class="archive-view">
    <h2 id="archive-heading">{{ t('archive.data') }}</h2>
    <div class="archive-source" :class="{ dragging: dragDepth > 0 && !busy }"
      @dragenter.prevent="onDragEnter" @dragover.prevent @dragleave="dragDepth = Math.max(0, dragDepth - 1)" @drop.prevent="onDrop">
      <template v-if="source">
        <h3>{{ source.name }}</h3>
        <p v-if="source.recorder" class="archive-address">{{ t('archive.fromRecorder', { name: source.recorder }) }}</p>
        <p v-if="extent">{{ extent.from }} — {{ extent.to }}</p>
        <p>{{ t('channels') }} ({{ source.archive.chains.length }})</p>
      </template>
      <p v-else>{{ t('archive.dropHint') }}</p>
      <div class="archive-actions">
        <input ref="fileInput" id="archive-file" type="file" accept=".lpr,application/octet-stream" hidden @change="onFileSelected" />
        <button type="button" :disabled="busy" @click="fileInput?.click()">{{ t('archive.file') }}</button>
        <button type="button" :disabled="busy" @click="showRemoteImport">{{ t('archive.read') }}</button>
      </div>
      <p v-if="busy && !importDialog?.open" role="status">{{ t('loading') }}</p>
      <p v-if="error && !importDialog?.open" role="alert">{{ t(error.key, { status: error.status }) }}</p>
      <p v-if="savedName" role="status">{{ t('archive.saved', { name: savedName }) }}</p>
    </div>
    <dialog ref="importDialog" class="archive-import-dialog" aria-labelledby="archive-import-title" @cancel.prevent="closeImport">
      <form @submit.prevent="submitRemote">
        <h2 id="archive-import-title">{{ t('archive.read') }}</h2>
        <label for="archive-recorder">{{ t('recorder') }}</label>
        <RecorderPicker id="archive-recorder" ref="recorderPicker" :value="selectedRecorder" :options="recorders"
          :disabled="busy" @change="selectedRecorder = $event" />
        <p class="archive-clock-note">{{ t('archive.sameClock') }}</p>
        <label>{{ t('archive.from') }} <input v-model="from" type="datetime-local" step="1" :disabled="busy" required /></label>
        <label>{{ t('archive.to') }} <input v-model="to" type="datetime-local" step="1" :disabled="busy" required /></label>
        <label v-if="canSaveToDisk">{{ t('archive.receiveMode') }}
          <select v-model="receiveMode" :disabled="busy">
            <option value="open">{{ t('archive.openMode') }}</option>
            <option value="disk">{{ t('archive.diskMode') }}</option>
          </select>
        </label>
        <p v-if="busy" role="status">{{ t('loading') }}</p>
        <p v-if="error" role="alert">{{ t(error.key, { status: error.status }) }}</p>
        <div class="row">
          <button type="button" @click="closeImport">{{ t('cancel') }}</button>
          <button type="submit" :disabled="busy || !selectedRecorder.trim()">{{ t('archive.read') }}</button>
        </div>
      </form>
    </dialog>

    <div v-if="source" class="archive-result">
      <p v-if="!source.archive.chains.length">{{ t('archive.empty') }}</p>
      <template v-else>
        <label class="archive-channel">{{ t('name') }}
          <select v-model.number="selectedChannel" @change="page = 0">
            <option v-for="(items, index) in source.archive.chains" :key="items[0].offset" :value="index">
              {{ channelName(items) }}
            </option>
          </select>
        </label>
        <p v-if="steps">{{ t('archive.step', { seconds: steps }) }}</p>
        <p v-if="channel?.unsupported" role="status">{{ t('archive.unsupported') }}</p>
        <p v-if="!channel" role="alert">{{ t('archive.invalidSegment') }}</p>
        <template v-else-if="points.length">
          <SeriesPlot :key="`${revision}:${selectedChannel}`" :points="points" :label="channelLabel" :format-time="formatPlotTime" />
          <details :key="`${revision}:${selectedChannel}`">
            <summary>{{ t('archive.table') }}</summary>
            <div class="table-wrap archive-table">
              <table>
                <thead><tr><th>{{ t('archive.from') }}</th><th>{{ t('archive.to') }}</th><th>{{ t('value') }}</th><th>{{ t('unit') }}</th></tr></thead>
                <tbody>
                  <tr v-for="interval in pageRows" :key="String(interval.startTimeMicroseconds)">
                    <td>{{ formatArchiveTime(interval.startTimeMicroseconds) }}</td>
                    <td>{{ formatArchiveTime(interval.endTimeMicroseconds) }}</td>
                    <td class="channel-value">{{ interval.value ?? '—' }}</td>
                    <td>{{ interval.unit }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div v-if="pageCount > 1" class="table-pages">
              <button type="button" :disabled="page === 0" @click="page--">{{ t('archive.previousPage') }}</button>
              <span>{{ page + 1 }} / {{ pageCount }}</span>
              <button type="button" :disabled="page + 1 >= pageCount" @click="page++">{{ t('archive.nextPage') }}</button>
            </div>
          </details>
        </template>
      </template>
      <ExportDialog :formats="exportFormats" :channel-label="channelLabel" :create-file="exportArchive" />
    </div>
  </section>
</template>
