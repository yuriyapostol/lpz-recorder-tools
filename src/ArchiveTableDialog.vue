<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from './Dialog.vue'
import { formatArchiveSeconds } from './core/archives/archive-time'
import type { indexLprChannel } from './core/archives/lpr-channel'

const props = defineProps<{ channel: ReturnType<typeof indexLprChannel>; label: string }>()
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
    <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 9h18M3 14.5h18M10 9v11" />
    </svg>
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
              <td>{{ formatArchiveSeconds(interval.startTimeMicroseconds) }}</td>
              <td>{{ formatArchiveSeconds(interval.endTimeMicroseconds) }}</td>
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
