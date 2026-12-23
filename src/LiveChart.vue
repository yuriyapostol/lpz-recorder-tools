<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ExportDialog from './ExportDialog.vue'
import SeriesPlot from './SeriesPlot.vue'
import type { LiveChannel } from './core/channels/live-channel'
import { parseLiveValue } from './core/channels/plot'
import { liveChannelFile } from './exporters/live'

const props = defineProps<{
  history: readonly { time: number; channels: LiveChannel[]; breakBefore: boolean }[]
}>()
const { t, locale } = useI18n()
const selection = ref('')
const keyOf = (channel: LiveChannel) => JSON.stringify([channel.number, channel.name, channel.unit])
const options = computed(() => {
  const channels = new Map<string, LiveChannel>()
  for (let index = props.history.length - 1; index >= 0; index--) {
    for (const channel of props.history[index].channels) {
      const key = keyOf(channel)
      if (!channels.has(key) && parseLiveValue(channel.value) !== null) channels.set(key, channel)
    }
  }
  return Array.from(channels)
})
const selected = computed(() => options.value.find(([key]) => key === selection.value) ?? options.value[0])
const label = (channel: LiveChannel) =>
  [channel.number, channel.name].filter(Boolean).join(' · ') || t('name')
const points = computed(() => selected.value ? props.history.map(({ time, channels, breakBefore }) => {
  const channel = channels.find(item => keyOf(item) === selected.value?.[0])
  return { time, breakBefore, value: channel ? parseLiveValue(channel.value) : null, unit: channel?.unit }
}) : [])

function formatTime(time: number) {
  return new Date(time).toLocaleString(locale.value, {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
}

function exportLive(format: 'csv' | 'json' | 'lpr', separator: ',' | ';') {
  if (!selected.value || format === 'lpr') return
  return liveChannelFile(selected.value[1], points.value, format, separator)
}
</script>

<template>
  <section v-if="history.length" aria-labelledby="live-plot-heading">
    <div class="row">
      <h2 id="live-plot-heading">{{ t('plot.live') }}</h2>
      <label v-if="selected">{{ t('name') }}
        <select :value="selected[0]" @change="selection = ($event.target as HTMLSelectElement).value">
          <option v-for="[key, channel] in options" :key="key" :value="key">{{ label(channel) }}</option>
        </select>
      </label>
    </div>
    <template v-if="selected">
      <SeriesPlot :key="selected[0]" :points="points" :label="label(selected[1])" :format-time="formatTime" />
      <ExportDialog :formats="['csv', 'json']" :channel-label="label(selected[1])" :create-file="exportLive" />
    </template>
    <p v-else>{{ t('plot.empty') }}</p>
  </section>
</template>
