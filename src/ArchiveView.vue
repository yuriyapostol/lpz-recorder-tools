<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import ExportDialog from './ExportDialog.vue'
import ArchiveImportDialog from './ArchiveImportDialog.vue'
import ArchiveChannel from './ArchiveChannel.vue'
import MaterialIcon from './MaterialIcon.vue'
import ArchiveSettingsDialog from './ArchiveSettingsDialog.vue'
import RecorderSummary from './RecorderSummary.vue'
import StatusMessage from './StatusMessage.vue'
import { providePlotMarkers, resetMarkers } from './plot-markers'
import { demoArchive } from './api/adapters/demo-archive'
import { archiveSizeLimit, recorderArchive } from './api/adapters/lpz-archive'
import { probeRecorderClock } from './api/adapters/lpz-monitoring-archive'
import { RecorderError } from './api/recorder-error'
import { parseRecorderAddress } from './api/recorder-address'
import { LprFormatError, parseLprArchive } from './parsers/lpr'
import type { LprArchive, LprRecorderMetadata } from './parsers/lpr'
import { recorderDetailFields } from './locales/recorder-details'
import { archiveRequestTimeFromName, receivedArchiveName } from './core/archives/archive-name'
import { manualArchiveClockOffset } from './core/archives/archive-time'
import { dateTimeFields } from './locales/date-format'
import { archiveClockTime } from './core/channels/archive-backfill'
import type { TimeRange } from './core/channels/plot'

import { loadArchiveTimeSettings, storeArchiveTimeSettings, type ArchiveTimeBasis } from './storage/recorder-preferences'

const props = defineProps<{
  recorders: readonly { origin: string; name: string; id?: string; collapsedChannels?: string[] }[]
  defaultRecorder: string
  simulatedDemoOrigin?: string
  dynamicScale?: boolean
}>()
const emit = defineEmits<{ collapse: [id: string, channels: string[]] }>()
const { t, locale } = useI18n()
const importDialog = ref<InstanceType<typeof ArchiveImportDialog>>()
const settingsDialog = ref<InstanceType<typeof ArchiveSettingsDialog>>()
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
const displayTime = ref<'local' | 'recorder'>('recorder')
const correction = ref<number>()
const archiveStorageIssue = ref(false)
const channelSource = computed(() => {
  const opened = source.value
  if (!opened || correction.value === undefined) return opened
  const anchor = bounds.value?.start ?? (opened.archive.copiedAtSeconds || Date.now() / 1000) * 1000
  return { ...opened, clockOffset: manualArchiveClockOffset(anchor, correction.value) }
})
const sourceSize = computed(() => {
  const size = source.value?.blob.size ?? 0
  const unit = size >= 1_000_000 ? 'mb' : size >= 1000 ? 'kb' : 'bytes'
  const divisor = unit === 'mb' ? 1_000_000 : unit === 'kb' ? 1000 : 1
  return t('archive.size', {
    size: new Intl.NumberFormat(locale.value, { maximumFractionDigits: 2 }).format(size / divisor),
    unit: t('archive.sizeUnits.' + unit),
  })
})
const copiedAt = computed(() => {
  const seconds = source.value?.archive.copiedAtSeconds
  if (seconds) return new Intl.DateTimeFormat(locale.value, { ...dateTimeFields, timeZone: 'UTC' }).format(seconds * 1000)
})
const sourceTime = computed(() =>
  source.value?.kind === 'file' ? archiveRequestTimeFromName(source.value.name) : undefined,
)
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

function preferredArchiveTime(recorder?: LprRecorderMetadata) {
  try {
    return loadArchiveTimeSettings(window.localStorage, recorder)
  } catch {
    return undefined
  }
}

async function openArchive(
  blob: Blob, name: string, signal: AbortSignal, kind: 'file' | 'recorder', connection?: { id?: string; clockOffset?: number; startedAt: number; inputTime: ArchiveTimeBasis },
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
  settingsDialog.value?.close()
  archiveStorageIssue.value = false
  let settings
  try {
    settings = loadArchiveTimeSettings(window.localStorage, archive.recorder)
  } catch {
    archiveStorageIssue.value = true
  }
  correction.value = settings?.correction
  const clockOffset = connection?.clockOffset
  displayTime.value = clockOffset === undefined && correction.value === undefined
    ? 'recorder' : settings?.time ?? connection?.inputTime ?? 'recorder'
  source.value = {
    archive, name: connection ? receivedArchiveName(connection.startedAt, archive.recorder) : name,
    blob, downloadUrl, kind, recorderId: connection?.id, clockOffset,
  }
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

function submitRemote(address: string, period: TimeRange | { from: string; to: string }, saveToDisk: boolean,
  observation?: Awaited<ReturnType<typeof probeRecorderClock>>,
) {
  const startedAt = Date.now()
  const recorder = props.recorders.find(item => item.origin === address)
  void runImport(async (signal) => {
    const origin = address === props.simulatedDemoOrigin ? undefined : parseRecorderAddress(address)
    const transfer = (from: string, to: string) => origin ? recorderArchive(origin, from, to) : demoArchive(from, to)
    const localPeriod = 'start' in period ? period : undefined
    let clockOffset = origin ? observation?.clock : 0
    let request = 'from' in period ? transfer(period.from, period.to) : undefined
    if (!origin && localPeriod) request = transfer(archiveClockTime(localPeriod.start, 0), archiveClockTime(localPeriod.end, 0))
    const suggestedName = receivedArchiveName(startedAt, observation?.recorder)
    // The file picker needs the activation from the submit click, before any network requests.
    const file = saveToDisk && fileSystem.showSaveFilePicker
      ? await fileSystem.showSaveFilePicker({
        suggestedName,
        types: [{ description: 'LPR', accept: { 'application/octet-stream': ['.lpr'] } }],
      })
      : undefined
    signal.throwIfAborted()
    if (origin && localPeriod) {
      const clock = clockOffset ?? (await probeRecorderClock(origin, signal)).clock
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
      await openArchive(blob, request.name, signal, 'recorder', {
        id: recorder?.id, clockOffset, startedAt,
        inputTime: localPeriod ? 'local' : 'recorder',
      })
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

function applySettings(time: ArchiveTimeBasis, adjustment?: number) {
  displayTime.value = time
  correction.value = adjustment
  const opened = source.value
  if (!opened) return
  try {
    storeArchiveTimeSettings(window.localStorage, { time, correction: adjustment }, opened.archive.recorder)
    archiveStorageIssue.value = false
  } catch {
    archiveStorageIssue.value = true
  }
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
        <div>
          <div class="archive-file-heading">
            <a :href="source.downloadUrl" :download="source.name">{{ source.name }}</a>
            <span class="archive-file-size">{{ sourceSize }}</span>
          </div>
          <div v-if="sourceTime || copiedAt" class="archive-file-details">
            <span v-if="sourceTime">{{ t('archive.timeFromName') }} {{ sourceTime }}</span>
            <span v-if="copiedAt">
              {{ t('archive.copiedOnDevice') }} {{ copiedAt }}
            </span>
          </div>
        </div>
        <button type="button" class="recorder-settings-action archive-settings-action"
          :aria-label="t('configure')" :title="t('configure')" aria-haspopup="dialog"
          @click="settingsDialog?.show()">
          <MaterialIcon name="settings" />
        </button>
      </div>
      <div class="archive-actions">
        <input ref="fileInput" id="archive-file" type="file" accept=".lpr,application/octet-stream" hidden @change="onFileSelected" />
        <button type="button" :disabled="busy" @click="fileInput?.click()">{{ t('archive.file') }}</button>
        <button type="button" :disabled="busy" @click="showRemoteImport">{{ t('archive.read') }}</button>
      </div>
    </div>
    <div class="status-messages">
      <StatusMessage :tone="source ? 'success' : 'neutral'" role="status" :text="sourceMessage" />
      <StatusMessage v-if="busy && !importDialog?.open" tone="info" role="status" :text="t('loading')" />
      <StatusMessage v-else-if="error && !importDialog?.open" tone="error" role="alert"
        :text="t(error.key, { status: error.status })" />
      <StatusMessage v-else-if="savedName" tone="success" role="status" :text="t('archive.saved', { name: savedName })" />
      <StatusMessage v-if="archiveStorageIssue" tone="warning" role="alert" :text="t('storageIssue')" />
    </div>
    <ArchiveImportDialog :preferred-time="preferredArchiveTime" ref="importDialog" :simulated-demo-origin="simulatedDemoOrigin" :recorders="recorders" :default-recorder="defaultRecorder"
      :busy="busy" :can-save-to-disk="canSaveToDisk" :error="error && t(error.key, { status: error.status })"
      @cancel="cancelImport" @submit="submitRemote" />

    <ArchiveSettingsDialog v-if="source" ref="settingsDialog" :recorder="source.archive.recorder?.deviceName" :display-time="displayTime"
      :device-type="source.archive.recorder?.deviceType" :serial-number="source.archive.recorder?.serialNumber"
      :correction="correction" :has-clock="source.clockOffset !== undefined" @apply="applySettings" />
    <RecorderSummary v-if="source && (recorderTitle || source.archive.copiedAtSeconds)"
      :title="recorderTitle || t('recorder')" :details="recorderDetails" :clock-offset="source.clockOffset" />
    <section v-if="channelSource" class="archive-result" aria-labelledby="archive-channels-heading">
      <h2 id="archive-channels-heading" class="field-label">{{ t('channels') }} ({{ channelSource.archive.chains.length }})</h2>
      <template v-if="!channelSource.archive.chains.length">
        <p class="status-message" data-tone="neutral">{{ t('archive.empty') }}</p>
        <ExportDialog :formats="['lpr']" :create-file="exportOriginal" />
      </template>
      <ArchiveChannel v-for="chain in channelSource.archive.chains" :key="`${revision}:${chain[0].offset}`"
        :recorder="sourceRecorder" :bounds="bounds" :chain="chain" :source="channelSource" :display-time="displayTime" :dynamic-scale="dynamicScale"
        @collapse="(id, channels) => emit('collapse', id, channels)" />
    </section>
  </section>
</template>
