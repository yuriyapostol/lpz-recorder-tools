<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from './Dialog.vue'
import DateTimeInput from './DateTimeInput.vue'
import RecorderInput from './RecorderInput.vue'
import Select from './Select.vue'

const props = defineProps<{
  recorders: readonly { origin: string; name: string }[]
  defaultRecorder: string
  demoOrigin: string
  busy: boolean
  canSaveToDisk: boolean
  error?: string
}>()
const emit = defineEmits<{
  submit: [address: string, start: string, end: string, saveToDisk: boolean]
  cancel: []
}>()
const { t } = useI18n()
const dialog = ref<InstanceType<typeof Dialog>>()
const recorderInput = ref<InstanceType<typeof RecorderInput>>()
const selectedRecorder = ref('')
const receiveMode = ref<'open' | 'disk'>('open')
const realRange = ref({ from: '', to: '' })
const demoRange = ref({ from: '', to: '' })
const open = ref(false)

const isDemo = computed(() => selectedRecorder.value.trim() === props.demoOrigin)
const range = computed(() => isDemo.value ? demoRange.value : realRange.value)
watch(isDemo, demo => {
  if (!demo || range.value.from || range.value.to) return
  const now = Date.now()
  range.value.from = new Date(now - 15 * 60_000).toISOString().slice(0, 19)
  range.value.to = new Date(now).toISOString().slice(0, 19)
})

function showModal() {
  selectedRecorder.value = props.defaultRecorder || props.recorders[0]?.origin || ''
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
  if (address) emit('submit', address, range.value.from, range.value.to, receiveMode.value === 'disk')
}

defineExpose({ showModal, close, open })
</script>

<template>
  <Dialog ref="dialog" class="archive-import-dialog" :title="t('archive.read')" :submit-label="t('archive.read')"
    :disabled="busy || !selectedRecorder.trim()" @cancel="cancel" @submit="submit">
    <div>
      <span class="field-label">{{ t('recorder') }}</span>
      <RecorderInput id="archive-recorder" ref="recorderInput" :value="selectedRecorder" :options="recorders"
        :disabled="busy" @change="selectedRecorder = $event" />
    </div>
    <p class="archive-clock-note">{{ t(isDemo ? 'archive.demoClock' : 'archive.sameClock') }}</p>
    <DateTimeInput v-model="range.from" :label="t('archive.from')" :disabled="busy" />
    <DateTimeInput v-model="range.to" :label="t('archive.to')" :disabled="busy" />
    <Select v-if="canSaveToDisk" v-model="receiveMode" :label="t('archive.receiveMode')" :disabled="busy">
      <option value="open">{{ t('archive.openMode') }}</option>
      <option value="disk">{{ t('archive.diskMode') }}</option>
    </Select>
    <p v-if="busy" role="status">{{ t('loading') }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
  </Dialog>
</template>
