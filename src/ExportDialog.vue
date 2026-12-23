<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { downloadBlob } from './exporters/download'

type Format = 'csv' | 'json' | 'lpr'

const props = defineProps<{
  formats: readonly Format[]
  channelLabel?: string
  createFile: (format: Format, separator: ',' | ';') => { blob: Blob; name: string } | undefined
}>()
const { t } = useI18n()
const dialog = ref<HTMLDialogElement>()
const titleId = useId()
const format = ref<Format>('csv')
const separator = ref<',' | ';'>(',')
const failed = ref(false)
const isAvailable = computed(() => props.formats.includes(format.value))

function show() {
  if (!isAvailable.value && props.formats[0]) format.value = props.formats[0]
  failed.value = false
  dialog.value?.showModal()
}

function save() {
  if (!isAvailable.value) return
  try {
    const file = props.createFile(format.value, separator.value)
    if (!file) throw new Error('Export source is unavailable')
    downloadBlob(file.blob, file.name)
    dialog.value?.close()
  } catch {
    failed.value = true
  }
}
</script>

<template>
  <footer class="export-footer">
    <button type="button" @click="show">{{ t('export.open') }}</button>
  </footer>
  <dialog ref="dialog" :aria-labelledby="titleId">
    <form @submit.prevent="save">
      <h2 :id="titleId">{{ t('export.open') }}</h2>
      <p v-if="channelLabel && format !== 'lpr'">{{ t('export.channel', { name: channelLabel }) }}</p>
      <label>{{ t('export.format') }}
        <select v-model="format" autofocus @change="failed = false">
          <option v-for="item in formats" :key="item" :value="item">{{ t(`export.formats.${item}`) }}</option>
        </select>
      </label>
      <label v-if="format === 'csv'">{{ t('export.separator') }}
        <select v-model="separator">
          <option value=",">{{ t('export.comma') }}</option>
          <option value=";">{{ t('export.semicolon') }}</option>
        </select>
      </label>
      <p v-if="failed" role="alert">{{ t('export.failed') }}</p>
      <div class="row">
        <button type="button" @click="dialog?.close()">{{ t('cancel') }}</button>
        <button type="submit" :disabled="!isAvailable">{{ t('export.download') }}</button>
      </div>
    </form>
  </dialog>
</template>
