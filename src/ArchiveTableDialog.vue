<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from './Dialog.vue'
import MaterialIcon from './MaterialIcon.vue'
import { formatArchiveSeconds } from './core/archives/archive-time'
import type { indexLprChannel } from './core/archives/lpr-channel'

const props = defineProps<{ channel: ReturnType<typeof indexLprChannel>; label: string; clockOffset?: number }>()
const { t } = useI18n()
const title = computed(() => `${t('archive.table')} — ${props.label}`)
const dialog = ref<InstanceType<typeof Dialog>>()
const open = ref(false)
const page = ref(0)
const pageSize = 100
const pageCount = computed(() => Math.ceil(props.channel.length / pageSize))
const pageRows = computed(() => {
  const rows = []
  const start = page.value * pageSize
  const end = Math.min(props.channel.length, start + pageSize)
  for (let index = start; index < end; index++) {
    const row = props.channel.at(index)
    if (row) rows.push(row)
  }
  return rows
})

function show() {
  open.value = true
  dialog.value?.showModal()
}
</script>

<template>
  <button type="button" class="table-action" :title="title" :aria-label="title" aria-haspopup="dialog" @click="show">
    <MaterialIcon name="table_chart" />
  </button>
  <Dialog ref="dialog" class="archive-table-dialog" :title="title" @cancel="open = false">
    <template v-if="open">
      <div :key="page" class="table-wrap archive-table">
        <table :aria-label="title">
          <thead>
            <tr>
              <th scope="col">{{ t('archive.from') }}</th>
              <th scope="col">{{ t('archive.to') }}</th>
              <th scope="col">{{ t('value') }}</th>
              <th scope="col">{{ t('unit') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="interval in pageRows" :key="String(interval.startTimeMicroseconds)">
              <td>{{ formatArchiveSeconds(interval.startTimeMicroseconds, clockOffset) }}</td>
              <td>{{ formatArchiveSeconds(interval.endTimeMicroseconds, clockOffset) }}</td>
              <td class="channel-value">{{ interval.value ?? '—' }}</td>
              <td>{{ interval.unit }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="pageCount > 1" class="table-pages">
        <button type="button" :disabled="page === 0" @click="page--">{{ t('archive.previousPage') }}</button>
        <span aria-live="polite">{{ page + 1 }} / {{ pageCount }}</span>
        <button type="button" :disabled="page + 1 >= pageCount" @click="page++">{{ t('archive.nextPage') }}</button>
      </div>
    </template>
  </Dialog>
</template>
