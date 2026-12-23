<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ExportDialog from './ExportDialog.vue'
import SeriesPlot from './SeriesPlot.vue'
import type { LiveChannel } from './core/channels/live-channel'
import type { LiveHistoryView } from './core/channels/live-history'
import { liveChannelFile } from './exporters/live'

const props = defineProps<{ history: LiveHistoryView; minutes: number }>()
const { t, locale } = useI18n()
const selection = ref('')
const selected = computed(() => props.history.options.find(item => item.key === selection.value) ?? props.history.options[0])
const label = (channel: LiveChannel) =>
  [channel.number, channel.name].filter(Boolean).join(' · ') || t('name')
const points = computed(() => selected.value ? props.history.points(selected.value, props.minutes) : [])

function formatTime(time: number) {
  return new Date(time).toLocaleString(locale.value, {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
}

function exportLive(format: 'csv' | 'json' | 'lpr', separator: ',' | ';') {
  if (!selected.value || format === 'lpr') return
  return liveChannelFile(selected.value.channel, props.history.points(selected.value), format, separator)
}
</script>

<template>
  <section v-if="history.length" aria-labelledby="live-plot-heading">
    <div class="row">
      <h2 id="live-plot-heading">{{ t('plot.live') }}</h2>
      <label v-if="selected">{{ t('name') }}
        <select :value="selected.key" @change="selection = ($event.target as HTMLSelectElement).value">
          <option v-for="{ key, channel } in history.options" :key="key" :value="key">{{ label(channel) }}</option>
        </select>
      </label>
    </div>
    <template v-if="selected">
      <SeriesPlot :key="selected.key" :points="points" :duration-ms="minutes * 60_000" :label="label(selected.channel)" :format-time="formatTime" />
      <ExportDialog :formats="['csv', 'json']" :channel-label="label(selected.channel)" :create-file="exportLive" />
    </template>
    <p v-else>{{ t('plot.empty') }}</p>
  </section>
</template>
