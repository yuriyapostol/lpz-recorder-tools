<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from './Dialog.vue'
import Select from './Select.vue'
import { downloadBlob } from './exporters/download'
import type { TimeRange } from './core/channels/plot'

type Format = 'csv' | 'json' | 'lpr'

const props = defineProps<{
  formats: readonly Format[]
  channelLabel?: string
  selection?: TimeRange
  createFile: (format: Format, separator: ',' | ';', selection?: TimeRange) => { blob: Blob; name: string } | undefined
}>()
const { t } = useI18n()
const dialog = ref<InstanceType<typeof Dialog>>()
const format = ref<Format>('csv')
const separator = ref<',' | ';'>(',')
const failed = ref(false)
const selection = shallowRef<TimeRange>()
const scope = ref<'all' | 'selection'>('all')
const actionLabel = computed(() => props.channelLabel ? t('export.action', { name: props.channelLabel }) : t('export.open'))
const isAvailable = computed(() => props.formats.includes(format.value))
const canExportSelection = computed(() => selection.value !== undefined && format.value !== 'lpr')

function show() {
  if (!isAvailable.value && props.formats[0]) format.value = props.formats[0]
  selection.value = props.selection ? { ...props.selection } : undefined
  scope.value = 'all'
  failed.value = false
  dialog.value?.showModal()
}

function save() {
  if (!isAvailable.value) return
  try {
    const range = canExportSelection.value && scope.value === 'selection' ? selection.value : undefined
    const file = props.createFile(format.value, separator.value, range)
    if (!file) throw new Error('Export source is unavailable')
    downloadBlob(file.blob, file.name)
    dialog.value?.close()
  } catch {
    failed.value = true
  }
}
</script>

<template>
  <button type="button" class="export-action" :aria-label="actionLabel" :title="actionLabel" @click="show">
    <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
    </svg>
  </button>
  <Dialog ref="dialog" :title="t('export.open')" :submit-label="t('export.download')" :disabled="!isAvailable" @submit="save">
    <template #subtitle>
      <p v-if="channelLabel && format !== 'lpr'" class="export-channel">{{ channelLabel }}</p>
    </template>
    <fieldset v-if="canExportSelection" class="export-scope" :aria-label="t('export.scope')">
      <label><input v-model="scope" type="radio" name="export-scope" value="all" />{{ t('export.all') }}</label>
      <label><input v-model="scope" type="radio" name="export-scope" value="selection" />{{ t('export.selected') }}</label>
    </fieldset>
    <Select v-model="format" :label="t('export.format')" autofocus @change="failed = false">
      <option v-for="item in formats" :key="item" :value="item">{{ t(`export.formats.${item}`) }}</option>
    </Select>
    <Select v-if="format === 'csv'" v-model="separator" :label="t('export.separator')">
      <option value=",">{{ t('export.comma') }}</option>
      <option value=";">{{ t('export.semicolon') }}</option>
    </Select>
    <p v-if="failed" role="alert">{{ t('export.failed') }}</p>
  </Dialog>
</template>
