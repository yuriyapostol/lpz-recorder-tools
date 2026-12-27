<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import ExportDialog from './ExportDialog.vue'
import ArchiveImportDialog from './ArchiveImportDialog.vue'
import ArchiveChannel from './ArchiveChannel.vue'
import MaterialIcon from './MaterialIcon.vue'
import RecorderSummary from './RecorderSummary.vue'
import { providePlotMarkers, resetMarkers } from './plot-markers'
import { demoArchive } from './api/adapters/demo-archive'
import { archiveSizeLimit, recorderArchive } from './api/adapters/lpz-archive'
import { probeRecorderClock } from './api/adapters/lpz-monitoring-archive'
import { RecorderError } from './api/recorder-error'
import { parseRecorderOrigin } from './api/recorder-origin'
import { LprFormatError, parseLprArchive } from './parsers/lpr'
import type { LprArchive } from './parsers/lpr'
import { recorderDetailFields } from './locales/recorder-details'
import { localDateTime } from './core/archives/local-period'
import { archiveClockTime } from './core/channels/archive-backfill'
import type { TimeRange } from './core/channels/plot'

const props = defineProps<{
  recorders: readonly { origin: string; name: string; id?: string; collapsedChannels?: string[] }[]
  defaultRecorder: string
  demoOrigin: string
  dynamicScale?: boolean
}>()
const emit = defineEmits<{ collapse: [id: string, channels: string[]] }>()
const { t, locale } = useI18n()
const importDialog = ref<InstanceType<typeof ArchiveImportDialog>>()
const fileInput = ref<HTMLInputElement>()
const savedName = ref('')
const source = shallowRef<{
  archive: LprArchive
  name: string
  blob: Blob
  downloadUrl: string
  kind: 'file' | 'recorder'
  recorderId?: string
  clockOffset?: number
}>()
const revision = ref(0)
const dragDepth = ref(0)
const busy = ref(false)
const error = ref<{ key: string; status?: number }>()
const fileSystem = window as Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string
    types: { description: string; accept: Record<string, string[]> }[]
  }) => Promise<FileSystemFileHandle>
}
const canSaveToDisk = typeof fileSystem.showSaveFilePicker === 'function'
let operation: AbortController | undefined

const markers = providePlotMarkers()
const bounds = computed(() => {
  const blocks = source.value?.archive.blocks
  if (!blocks?.length) return
  let start = Infinity, end = -Infinity
  for (const block of blocks) {
    start = Math.min(start, Number(block.startTimeMicroseconds) / 1000)
    end = Math.max(end, Number(block.endTimeMicroseconds) / 1000)
  }
  return { start, end }
})
const sourceRecorder = computed(() => props.recorders.find(item => item.id && item.id === source.value?.recorderId))
const recorderTitle = computed(() => {
  const recorder = source.value?.archive.recorder
  if (recorder) return recorder.deviceName || t('recorder')
})
const recorderDetails = computed(() => recorderDetailFields(source.value?.archive.recorder, recorderTitle.value, locale.value))
const sourceMessage = computed(() => {
  const opened = source.value
  if (!opened) return t('archive.dropHint')
  const prefix = t(opened.kind === 'file' ? 'archive.fileOpened' : 'archive.dataReceived')
  return `${prefix} ${t('archive.replaceHint')}`
})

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

async function openArchive(
  blob: Blob, name: string, signal: AbortSignal, kind: 'file' | 'recorder', recorderId?: string, clockOffset?: number,
) {
  signal.throwIfAborted()
  if (blob.size > archiveSizeLimit) throw new RecorderError('archiveTooLarge')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  signal.throwIfAborted()
  const archive = parseLprArchive(bytes)
  const downloadUrl = URL.createObjectURL(blob)
  const previous = source.value
  resetMarkers(markers)
  revision.value++
  source.value = { archive, name, blob, downloadUrl, kind, recorderId, clockOffset }
  if (previous) URL.revokeObjectURL(previous.downloadUrl)
}

onUnmounted(() => {
  operation?.abort()
  if (source.value) URL.revokeObjectURL(source.value.downloadUrl)
})

function showRemoteImport() {
  if (busy.value) return
  error.value = undefined
  importDialog.value?.showModal()
}

function cancelImport() {
  operation?.abort()
  error.value = undefined
}

function submitRemote(address: string, period: TimeRange | { from: string; to: string }, saveToDisk: boolean) {
  const recorder = props.recorders.find(item => item.origin === address)
  void runImport(async (signal) => {
    const origin = address === props.demoOrigin ? undefined : parseRecorderOrigin(address)
    const transfer = (from: string, to: string) => origin ? recorderArchive(origin, from, to) : demoArchive(from, to)
    const localPeriod = 'start' in period ? period : undefined
    let clockOffset = origin ? undefined : 0
    let request = 'from' in period ? transfer(period.from, period.to) : undefined
    if (!origin && localPeriod) request = transfer(archiveClockTime(localPeriod.start, 0), archiveClockTime(localPeriod.end, 0))
    const suggestedName = request?.name ?? (localPeriod
      ? `archive-${localDateTime(localPeriod.start).replaceAll(':', '-')}.lpr` : 'archive.lpr')
    // The file picker needs the activation from the submit click, before any network requests.
    const file = saveToDisk && fileSystem.showSaveFilePicker
      ? await fileSystem.showSaveFilePicker({
        suggestedName,
        types: [{ description: 'LPR', accept: { 'application/octet-stream': ['.lpr'] } }],
      })
      : undefined
    signal.throwIfAborted()
    if (origin && localPeriod) {
      const { clock } = await probeRecorderClock(origin, signal)
      signal.throwIfAborted()
      if (clock === undefined) throw new RecorderError('archiveClock')
      clockOffset = clock
      request = transfer(archiveClockTime(localPeriod.start, clock), archiveClockTime(localPeriod.end, clock))
    }
    if (!request) throw new RecorderError('invalidPeriod')
    if (file) {
      await request.write(() => file.createWritable(), signal)
      savedName.value = file.name
    } else {
      const blob = await request.read(signal)
      await openArchive(blob, request.name, signal, 'recorder', recorder?.id, clockOffset)
    }
    importDialog.value?.close()
  })
}

function openFile(file?: File) {
  if (file) void runImport((signal) => openArchive(file, file.name, signal, 'file'))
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

function exportOriginal() {
  if (source.value) return { blob: source.value.blob, name: source.value.name }
}
</script>

<template>
  <section aria-labelledby="archive-heading" class="archive-view">
    <div class="field-label status-heading">
      <h2 id="archive-heading">{{ t('archive.data') }}</h2>
    </div>
    <div class="archive-source" :class="{ dragging: dragDepth > 0 && !busy }"
      @dragenter.prevent="onDragEnter" @dragover.prevent @dragleave="dragDepth = Math.max(0, dragDepth - 1)" @drop.prevent="onDrop">
      <div v-if="source" class="archive-current">
        <MaterialIcon name="description" />
        <a :href="source.downloadUrl" :download="source.name">{{ source.name }}</a>
      </div>
      <div class="archive-actions">
        <input ref="fileInput" id="archive-file" type="file" accept=".lpr,application/octet-stream" hidden @change="onFileSelected" />
        <button type="button" :disabled="busy" @click="fileInput?.click()">{{ t('archive.file') }}</button>
        <button type="button" :disabled="busy" @click="showRemoteImport">{{ t('archive.read') }}</button>
      </div>
    </div>
    <p class="status-message" :data-tone="source ? 'success' : 'neutral'" role="status">{{ sourceMessage }}</p>
    <p v-if="busy && !importDialog?.open" class="status-message" data-tone="info" role="status">{{ t('loading') }}</p>
    <p v-else-if="error && !importDialog?.open" class="status-message" data-tone="error" role="alert">
      {{ t(error.key, { status: error.status }) }}
    </p>
    <p v-else-if="savedName" class="status-message" data-tone="success" role="status">{{ t('archive.saved', { name: savedName }) }}</p>
    <ArchiveImportDialog ref="importDialog" :demo-origin="demoOrigin" :recorders="recorders" :default-recorder="defaultRecorder"
      :busy="busy" :can-save-to-disk="canSaveToDisk" :error="error && t(error.key, { status: error.status })"
      @cancel="cancelImport" @submit="submitRemote" />

    <RecorderSummary v-if="recorderTitle" :title="recorderTitle" :details="recorderDetails" />
    <section v-if="source" class="archive-result" aria-labelledby="archive-channels-heading">
      <h2 id="archive-channels-heading" class="field-label">{{ t('channels') }} ({{ source.archive.chains.length }})</h2>
      <template v-if="!source.archive.chains.length">
        <p class="status-message" data-tone="neutral">{{ t('archive.empty') }}</p>
        <ExportDialog :formats="['lpr']" :create-file="exportOriginal" />
      </template>
      <ArchiveChannel v-for="chain in source.archive.chains" :key="`${revision}:${chain[0].offset}`"
        :recorder="sourceRecorder" :bounds="bounds" :chain="chain" :source="source" :dynamic-scale="dynamicScale"
        @collapse="(id, channels) => emit('collapse', id, channels)" />
    </section>
  </section>
</template>
