<script setup lang="ts">
import { computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ChannelPanel from './ChannelPanel.vue'
import ExportDialog from './ExportDialog.vue'
import SeriesPlot from './SeriesPlot.vue'
import type { LiveHistoryView } from './core/channels/live-history'
import type { LiveChannel } from './core/channels/live-channel'
import type { PlotScale, TimeRange } from './core/channels/plot'
import type { RecorderProfile } from './storage/recorder-preferences'
import { liveChannelFile } from './exporters/live'
import { providePlotMarkers, resetMarkers } from './plot-markers'

const props = defineProps<{
  history: LiveHistoryView; seconds: number; recorder?: RecorderProfile; scales?: Record<string, PlotScale>; dynamicScale?: boolean
  snapshot?: { channels: readonly LiveChannel[] }
}>()
const emit = defineEmits<{ collapse: [id: string, channels: string[]] }>()
const { t } = useI18n()
const markers = providePlotMarkers()
const channelCount = computed(() => props.snapshot?.channels.length ?? props.history.options.length)
watch(() => props.history.length, length => {
  if (!length) resetMarkers(markers)
})
function exportLive(
  entry: LiveHistoryView['options'][number], format: 'csv' | 'json' | 'lpr', separator: ',' | ';', selection?: TimeRange,
) {
  if (format !== 'lpr') return liveChannelFile(entry.channel, props.history.points(entry), format, separator, selection)
}
</script>

<template>
  <section v-if="history.length" class="live-chart" aria-labelledby="live-plot-heading">
    <h2 id="live-plot-heading" class="field-label">{{ t('channels') }} ({{ channelCount }})</h2>
    <p v-if="history.length && !channelCount" class="status-message" data-tone="neutral">{{ t('empty') }}</p>
    <ChannelPanel v-for="entry in history.options" :key="entry.key" :number="entry.channel.number"
      :name="entry.channel.name" :recorder="recorder" @collapse="(id, channels) => emit('collapse', id, channels)">
      <template #actions="{ label, collapsed }">
        <ExportDialog v-if="!collapsed" :formats="['csv', 'json']" :channel-label="label" :selection="markers.selection"
          :create-file="(format, separator, selection) => exportLive(entry, format, separator, selection)" />
      </template>
      <template #default="{ label }">
        <SeriesPlot :points="history.window(entry, seconds)" :duration-ms="seconds * 1000"
          :scale="dynamicScale ? undefined : scales?.[entry.key]" :label="label" />
      </template>
    </ChannelPanel>
  </section>
</template>
