<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from './Dialog.vue'
import MaterialIcon from './MaterialIcon.vue'
import Select from './Select.vue'
import { downloadBlob } from './exporters/download'
import type { TimeRange } from './core/channels/plot'

import type { ArchiveExportTime } from './exporters/archive'

type Format = 'csv' | 'json' | 'lpr'

const props = defineProps<{
  formats: readonly Format[]
  channelLabel?: string
  selection?: TimeRange
  archiveTime?: Exclude<ArchiveExportTime, 'both'>
  localTimeAvailable?: boolean
  createFile: (format: Format, separator: ',' | ';', selection?: TimeRange, time?: ArchiveExportTime) => { blob: Blob; name: string } | undefined
}>()
const { t } = useI18n()
const dialog = ref<InstanceType<typeof Dialog>>()
const exportTime = ref<ArchiveExportTime>('recorder')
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
  exportTime.value = props.archiveTime ?? 'recorder'
  failed.value = false
  dialog.value?.showModal()
}

function save() {
  if (!isAvailable.value) return
  try {
    const range = canExportSelection.value && scope.value === 'selection' ? selection.value : undefined
    const file = props.createFile(format.value, separator.value, range, props.archiveTime ? exportTime.value : undefined)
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
    <MaterialIcon name="download" />
  </button>
  <Dialog ref="dialog" :title="t('export.open')" :submit-label="t('export.download')" :disabled="!isAvailable" @submit="save">
    <template #subtitle>
      <p v-if="channelLabel && format !== 'lpr'" class="dialog-context">{{ channelLabel }}</p>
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
    <Select v-if="archiveTime && format !== 'lpr'" v-model="exportTime" :label="t('export.time')">
      <option value="recorder">{{ t('archive.recorderTime') }}</option>
      <option value="local" :disabled="!localTimeAvailable">{{ t('archive.localTime') }}</option>
      <option value="both" :disabled="!localTimeAvailable">{{ t('export.bothTimes') }}</option>
    </Select>
    <p v-if="failed" class="status-message" data-tone="error" role="alert">{{ t('export.failed') }}</p>
  </Dialog>
</template>
