<script setup lang="ts">
import { watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ChannelPanel from './ChannelPanel.vue'
import ExportDialog from './ExportDialog.vue'
import SeriesPlot from './SeriesPlot.vue'
import type { LiveHistoryView } from './core/channels/live-history'
import type { PlotScale } from './core/channels/plot'
import type { RecorderProfile } from './storage/recorder-preferences'
import { liveChannelFile } from './exporters/live'
import { providePlotMarkers, resetMarkers } from './plot-markers'

const props = defineProps<{
  history: LiveHistoryView; seconds: number; recorder?: RecorderProfile; scales?: Record<string, PlotScale>; dynamicScale?: boolean
}>()
const emit = defineEmits<{ collapse: [id: string, channels: string[]] }>()
const { t } = useI18n()
const markers = providePlotMarkers()
watch(() => props.history.length, length => {
  if (!length) resetMarkers(markers)
})
function exportLive(entry: LiveHistoryView['options'][number], format: 'csv' | 'json' | 'lpr', separator: ',' | ';') {
  if (format !== 'lpr') return liveChannelFile(entry.channel, props.history.points(entry), format, separator)
}
</script>

<template>
  <section v-if="history.length" aria-labelledby="live-plot-heading">
    <h2 id="live-plot-heading">{{ t('plot.live') }}</h2>
    <p v-if="!history.options.length">{{ t('plot.empty') }}</p>
    <ChannelPanel v-for="entry in history.options" :key="entry.key" :number="entry.channel.number"
      :name="entry.channel.name" :recorder="recorder" @collapse="(id, channels) => emit('collapse', id, channels)">
      <template #actions="{ label }">
        <ExportDialog :formats="['csv', 'json']" :channel-label="label"
          :create-file="(format, separator) => exportLive(entry, format, separator)" />
      </template>
      <template #default="{ label }">
        <SeriesPlot :points="history.window(entry, seconds)" :duration-ms="seconds * 1000"
          :scale="dynamicScale ? undefined : scales?.[entry.key]" :label="label" />
      </template>
    </ChannelPanel>
  </section>
</template>
