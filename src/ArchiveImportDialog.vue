<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from './Dialog.vue'
import DateTimeInput from './DateTimeInput.vue'
import RecorderInput from './RecorderInput.vue'
import Select from './Select.vue'
import { localArchivePeriod, localArchivePreset, localDateTime } from './core/archives/local-period'
import { probeRecorderClock } from './api/adapters/lpz-monitoring-archive'
import { parseRecorderAddress } from './api/recorder-address'
import { useRecorderTime } from './use-recorder-time'
import { archiveClockTime } from './core/channels/archive-backfill'
import { demoDevice } from './core/channels/demo'
import type { LprRecorderMetadata } from './parsers/lpr'
import type { ArchiveTimeSettings } from './storage/recorder-preferences'
import type { TimeRange } from './core/channels/plot'

const props = defineProps<{
  recorders: readonly { origin: string; name: string }[]
  defaultRecorder: string
  preferredTime: (recorder?: LprRecorderMetadata) => ArchiveTimeSettings | undefined
  simulatedDemoOrigin?: string
  busy: boolean
  canSaveToDisk: boolean
  error?: string
}>()
const emit = defineEmits<{
  submit: [address: string, period: TimeRange | { from: string; to: string }, saveToDisk: boolean, observation?: Awaited<ReturnType<typeof probeRecorderClock>>]
  cancel: []
}>()
const { t } = useI18n()
const dialog = ref<InstanceType<typeof Dialog>>()
const recorderInput = ref<InstanceType<typeof RecorderInput>>()
const selectedRecorder = ref('')
const receiveMode = ref<'open' | 'disk'>('open')
const localRange = ref<{ from: string; to: string; preset?: TimeRange }>({ from: '', to: '' })
const recorderRange = ref({ from: '', to: '' })
const timeBasis = ref<'local' | 'recorder'>('local')
const invalidPeriod = ref(false)
const open = ref(false)
const periodPresets = { lastHour: 3600, lastDay: 86400, yesterday: null }

const isSimulatedDemo = computed(() => selectedRecorder.value.trim() === props.simulatedDemoOrigin)
const useLocalTime = computed(() => timeBasis.value === 'local')
const observation = shallowRef<Awaited<ReturnType<typeof probeRecorderClock>>>()
const checking = ref(false)
const offset = computed(() => observation.value?.clock)
const recorderTime = useRecorderTime(() => open.value ? offset.value : undefined)
let probe: AbortController | undefined
let timeEdited = false

function stopProbe() {
  probe?.abort()
  probe = undefined
  checking.value = false
}

async function checkClock() {
  stopProbe()
  observation.value = undefined
  if (isSimulatedDemo.value) {
    observation.value = { clock: 0, recorder: demoDevice }
    const preferred = props.preferredTime(demoDevice)
    if (!timeEdited && preferred) switchTimeBasis(preferred.time, false)
    return
  }
  const controller = new AbortController()
  probe = controller
  checking.value = true
  try {
    const origin = parseRecorderAddress(selectedRecorder.value.trim())
    const result = await probeRecorderClock(origin, controller.signal)
    if (probe === controller) {
      observation.value = result
      const preferred = props.preferredTime(result.recorder)
      if (!timeEdited && preferred) switchTimeBasis(preferred.time, false)
    }
  } catch {
    if (probe === controller) observation.value = { clock: undefined, recorder: undefined }
  } finally {
    if (probe === controller) stopProbe()
  }
}

watch([open, selectedRecorder], ([visible, address], [wasVisible, previousAddress]) => {
  stopProbe()
  observation.value = undefined
  if (!visible) return
  timeEdited = false
  timeBasis.value = 'local'
  if (wasVisible && address !== previousAddress) recorderRange.value = { from: '', to: '' }
  if (isSimulatedDemo.value || props.recorders.some(item => item.origin === address.trim())) void checkClock()
})

function switchTimeBasis(target: 'local' | 'recorder', edited = true) {
  if (timeBasis.value === target) return
  timeEdited = edited
  invalidPeriod.value = false
  timeBasis.value = target
  const clock = offset.value
  if (clock === undefined) return
  const convert = (bound: 'from' | 'to') => {
    const value = target === 'recorder' ? localRange.value[bound] : recorderRange.value[bound]
    if (!value) return { text: '' }
    const calendar = value.length === 16 ? value + ':00' : value
    if (target === 'recorder') {
      const time = localRange.value.preset?.[bound === 'from' ? 'start' : 'end'] ?? Date.parse(calendar)
      return { text: localDateTime(time) === calendar ? archiveClockTime(time, clock) : '' }
    }
    const wall = Date.parse(calendar + 'Z')
    const time = wall - clock * 1000
    return Number.isFinite(wall) && archiveClockTime(wall, 0) === calendar ? { text: localDateTime(time), time } : { text: '' }
  }
  const from = convert('from')
  const to = convert('to')
  if (target === 'recorder') recorderRange.value = { from: from.text, to: to.text }
  else localRange.value = {
    from: from.text, to: to.text,
    preset: from.time !== undefined && to.time !== undefined && from.time < to.time
      ? { start: from.time, end: to.time } : undefined,
  }
}
const range = computed(() => useLocalTime.value ? localRange.value : recorderRange.value)

function showModal() {
  selectedRecorder.value = props.defaultRecorder || props.recorders[0]?.origin || ''
  timeBasis.value = 'local'
  invalidPeriod.value = false
  open.value = true
  dialog.value?.showModal()
}

function close() {
  open.value = false
  dialog.value?.close()
}

function cancel() {
  open.value = false
  emit('cancel')
}

function submit() {
  recorderInput.value?.close()
  const address = selectedRecorder.value.trim()
  const { from, to } = range.value
  if (props.busy || !address || !from || !to) return
  const period = useLocalTime.value ? localRange.value.preset ?? localArchivePeriod(from, to) : { from, to }
  invalidPeriod.value = !period
  if (period) emit('submit', address, period, receiveMode.value === 'disk', observation.value)
}

function fillPeriod(seconds: number | null) {
  const now = Date.now()
  if (useLocalTime.value) {
    const preset = localArchivePreset(now, seconds)
    localRange.value = { from: localDateTime(preset.start), to: localDateTime(preset.end), preset }
  } else {
    const clock = offset.value
    if (clock === undefined) return
    const wall = now + clock * 1000
    const preset = localArchivePreset(wall, seconds, true)
    recorderRange.value = { from: archiveClockTime(preset.start, 0), to: archiveClockTime(preset.end, 0) }
  }
  invalidPeriod.value = false
}

function updateBound(bound: 'from' | 'to', value: string) {
  range.value[bound] = value
  if (useLocalTime.value) localRange.value.preset = undefined
  invalidPeriod.value = false
}

defineExpose({ showModal, close, open })
</script>

<template>
  <Dialog ref="dialog" class="archive-import-dialog" :title="t('archive.read')" :submit-label="t('archive.read')"
    :disabled="busy || checking || !selectedRecorder.trim() || !range.from || !range.to" @cancel="cancel" @submit="submit">
    <div>
      <span class="field-label">{{ t('recorder') }}</span>
      <RecorderInput id="archive-recorder" ref="recorderInput" :value="selectedRecorder" :options="recorders"
        :disabled="busy" @change="selectedRecorder = $event" />
    </div>
    <p class="input-hint archive-period-hint">{{ t('archive.periodTimeHint') + ' ' }}
      <i18n-t keypath="archive.periodExample" scope="global">
        <template v-for="(seconds, preset) in periodPresets" :key="preset" #[preset]>
          <button type="button" class="archive-period-example" :disabled="busy || (!useLocalTime && offset === undefined)"
            @click="fillPeriod(seconds)">{{ t('archive.periodPresets.' + preset) }}</button>
        </template>
      </i18n-t>
    </p>
    <p class="input-hint archive-period-hint archive-clock-status">
      <span>{{ t('archive.recorderTime') }} <span class="recorder-time-value">{{ recorderTime }}</span>.</span>
      <span v-if="!isSimulatedDemo && selectedRecorder.trim()">
        <button type="button" class="archive-period-example"
          :disabled="busy || checking" @click="checkClock">
          {{ t(checking ? 'loading' : 'archive.checkClock') }}
        </button><template v-if="!checking">.</template>
      </span>
    </p>
    <Select :model-value="timeBasis" :label="t('archive.timeBasis')" :disabled="busy || checking"
      @update:model-value="switchTimeBasis">
      <option value="local">{{ t('archive.inputTimeLocal') }}</option>
      <option value="recorder">{{ t('archive.inputTimeRecorder') }}</option>
    </Select>
    <p v-if="!checking && offset === undefined" class="input-hint">{{ t('archive.switchUnavailable') }}</p>
    <DateTimeInput :model-value="range.from" :label="t('archive.from')" :hint="t('archive.inclusive')" :disabled="busy"
      @update:model-value="updateBound('from', $event)" />
    <DateTimeInput :model-value="range.to" :label="t('archive.to')" :disabled="busy"
      @update:model-value="updateBound('to', $event)" />
    <Select v-if="canSaveToDisk" v-model="receiveMode" :label="t('archive.receiveMode')" :disabled="busy">
      <option value="open">{{ t('archive.openMode') }}</option>
      <option value="disk">{{ t('archive.diskMode') }}</option>
    </Select>
    <p v-if="busy" class="status-message" data-tone="info" role="status">{{ t('loading') }}</p>
    <p v-if="invalidPeriod || error" class="status-message" data-tone="error" role="alert">
      {{ invalidPeriod ? t('errors.invalidPeriod') : error }}
    </p>
  </Dialog>
</template>

<style scoped>
.archive-period-hint { margin: 0; }
.archive-clock-status { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }

.recorder-time-value { color: CanvasText; }

.archive-period-example {
  padding: 0;
  border: 0;
  color: var(--link-color, LinkText);
  background: transparent;
  text-decoration: underline;
  cursor: pointer;
  font: inherit;
}

.archive-period-example:disabled {
  cursor: default;
  opacity: .6;
}
</style>
