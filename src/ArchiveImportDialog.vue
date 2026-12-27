<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from './Dialog.vue'
import DateTimeInput from './DateTimeInput.vue'
import RecorderInput from './RecorderInput.vue'
import Select from './Select.vue'
import { localArchivePeriod, localArchivePreset, localDateTime } from './core/archives/local-period'
import type { TimeRange } from './core/channels/plot'

const props = defineProps<{
  recorders: readonly { origin: string; name: string }[]
  defaultRecorder: string
  demoOrigin: string
  busy: boolean
  canSaveToDisk: boolean
  error?: string
}>()
const emit = defineEmits<{
  submit: [address: string, period: TimeRange | { from: string; to: string }, saveToDisk: boolean]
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

const isDemo = computed(() => selectedRecorder.value.trim() === props.demoOrigin)
const useLocalTime = computed(() => isDemo.value || timeBasis.value === 'local')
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
  if (period) emit('submit', address, period, receiveMode.value === 'disk')
}

function fillPeriod(seconds: number | null) {
  const preset = localArchivePreset(Date.now(), seconds)
  localRange.value = { from: localDateTime(preset.start), to: localDateTime(preset.end), preset }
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
    :disabled="busy || !selectedRecorder.trim() || !range.from || !range.to" @cancel="cancel" @submit="submit">
    <div>
      <span class="field-label">{{ t('recorder') }}</span>
      <RecorderInput id="archive-recorder" ref="recorderInput" :value="selectedRecorder" :options="recorders"
        :disabled="busy" @change="selectedRecorder = $event" />
    </div>
    <Select v-if="!isDemo" v-model="timeBasis" :label="t('archive.timeBasis')" :disabled="busy"
      @change="invalidPeriod = false">
      <option value="local">{{ t('archive.localTime') }}</option>
      <option value="recorder">{{ t('archive.recorderTime') }}</option>
    </Select>
    <p class="input-hint archive-period-hint">{{ t(useLocalTime ? 'archive.useLocalTime' : 'archive.sameClock') + ' ' }}
      <i18n-t v-if="useLocalTime" keypath="archive.periodExample" scope="global">
        <template v-for="(seconds, preset) in periodPresets" :key="preset" #[preset]>
          <button type="button" class="archive-period-example" :disabled="busy"
            @click="fillPeriod(seconds)">{{ t('archive.periodPresets.' + preset) }}</button>
        </template>
      </i18n-t>
    </p>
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
