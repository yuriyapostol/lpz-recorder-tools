<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from './Dialog.vue'
import Input from './Input.vue'
import Select from './Select.vue'

type DisplayTime = 'local' | 'recorder'

const props = defineProps<{
  recorder?: string
  deviceType?: string
  serialNumber?: string
  displayTime: DisplayTime
  correction?: number
  hasClock: boolean
}>()
const emit = defineEmits<{ apply: [time: DisplayTime, correction?: number] }>()
const { t } = useI18n()
const dialog = ref<InstanceType<typeof Dialog>>()
const time = ref<DisplayTime>('recorder')
const adjustment = ref('')
const correction = computed(() => {
  const value = adjustment.value.trim()
  if (!value) return undefined
  const parts = /^([+-]?)(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/.exec(value)
  if (!parts) return NaN
  const [, sign, hours, minutes, seconds = '0'] = parts
  return (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) * (sign === '-' ? -1 : 1)
})
const subtitle = computed(() => [props.recorder, props.deviceType, props.serialNumber].filter(Boolean).join(' — '))
const valid = computed(() => !Number.isNaN(correction.value))
const localAvailable = computed(() => props.hasClock || (valid.value && correction.value !== undefined))

function show() {
  time.value = props.displayTime
  adjustment.value = ''
  if (props.correction !== undefined) {
    const seconds = Math.abs(props.correction)
    const fields = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    adjustment.value = (props.correction < 0 ? '-' : '+') + fields.map(value => String(value).padStart(2, '0')).join(':')
  }
  dialog.value?.showModal()
}

function apply() {
  if (!valid.value || (time.value === 'local' && !localAvailable.value)) return
  emit('apply', time.value, correction.value)
  dialog.value?.close()
}

function close() {
  dialog.value?.close()
}

defineExpose({ show, close })
</script>

<template>
  <Dialog ref="dialog" :title="t('archive.settings')" :submit-label="t('save')"
    :disabled="!valid || (time === 'local' && !localAvailable)" @submit="apply">
    <template #subtitle>
      <p v-if="subtitle" class="dialog-context">{{ subtitle }}</p>
    </template>
    <Select v-model="time" :label="t('archive.displayTime')">
      <option value="local" :disabled="!localAvailable">{{ t('archive.inputTimeLocal') }}</option>
      <option value="recorder">{{ t('archive.inputTimeRecorder') }}</option>
    </Select>
    <Input v-model="adjustment" :label="t('archive.correction')" placeholder="-02:00"
      :error="valid ? undefined : t('archive.invalidCorrection')" />
    <p class="input-hint">{{ t('archive.correctionHint') }}</p>
  </Dialog>
</template>
