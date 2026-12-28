<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import ChannelPanel from './ChannelPanel.vue'
import ArchiveTableDialog from './ArchiveTableDialog.vue'
import ExportDialog from './ExportDialog.vue'
import SeriesPlot from './SeriesPlot.vue'
import { indexLprChannel } from './core/archives/lpr-channel'
import type { TimeRange } from './core/channels/plot'
import { archiveChannelCsv, archiveChannelJson, type ArchiveExportTime } from './exporters/archive'
import type { LprBlock } from './parsers/lpr'
import { usePlotMarkers } from './plot-markers'

const props = defineProps<{
  chain: readonly LprBlock[]
  recorder?: { id?: string; collapsedChannels?: string[] }
  bounds?: { start: number; end: number }
  source: { name: string; blob: Blob; clockOffset?: number }
  displayTime: 'local' | 'recorder'
  dynamicScale?: boolean
}>()
const emit = defineEmits<{ collapse: [id: string, channels: string[]] }>()
const { t } = useI18n()
const markers = usePlotMarkers()
const displayOffset = computed(() => props.displayTime === 'local' ? props.source.clockOffset : undefined)
const channel = computed(() => {
  try { return indexLprChannel(props.chain) } catch { return undefined }
})
const exportFormats = computed(() => channel.value?.length && !channel.value.unsupported
  ? ['csv', 'json', 'lpr'] as const
  : ['lpr'] as const)
const points = computed(() => {
  const indexed = channel.value
  return {
    length: indexed?.length ?? 0,
    at(index: number) {
      const interval = indexed?.at(index)
      if (interval) return {
        time: Number(interval.startTimeMicroseconds) / 1000,
        end: Number(interval.endTimeMicroseconds) / 1000,
        value: interval.value,
        unit: interval.unit,
      }
    },
  }
})

const scale = computed(() => {
  if (props.dynamicScale) return
  let minimum = Infinity, maximum = -Infinity
  for (const block of props.chain) {
    if (!block.scale) continue
    minimum = Math.min(minimum, block.scale.minimum)
    maximum = Math.max(maximum, block.scale.maximum)
  }
  if (minimum < maximum) return { minimum, maximum }
})

function exportArchive(format: 'csv' | 'json' | 'lpr', separator: ',' | ';', selection?: TimeRange, time: ArchiveExportTime = 'recorder') {
  if (format === 'lpr') return { blob: props.source.blob, name: props.source.name }
  const channel = props.chain[0]
  if (!channel) return
  const name = props.source.name.replace(/\.lpr$/i, '')
  const clock = { time, offset: props.source.clockOffset }
  const blob = format === 'csv'
    ? archiveChannelCsv(props.chain, separator, selection, clock)
    : archiveChannelJson(props.chain, selection, clock)
  return { blob, name: `${name}-${channel.channelId}.${format}` }
}
</script>

<template>
  <ChannelPanel :number="String(chain[0].channelId)" :name="chain.at(-1)?.channelName ?? ''" :recorder="recorder" archive-id
    @collapse="(id, channels) => emit('collapse', id, channels)">
    <template #actions="{ label, collapsed }">
      <ArchiveTableDialog v-if="channel?.length" :channel="channel" :label="label" :clock-offset="displayOffset" />
      <ExportDialog v-if="!collapsed" :formats="exportFormats" :channel-label="label"
        :archive-time="displayTime" :local-time-available="source.clockOffset !== undefined"
        :selection="markers.selection" :create-file="exportArchive" />
    </template>
    <template #default="{ label }">
      <p v-if="channel?.unsupported" class="status-message" data-tone="warning" role="status">{{ t('archive.unsupported') }}</p>
      <p v-if="!channel" class="status-message" data-tone="error" role="alert">{{ t('archive.invalidSegment') }}</p>
      <SeriesPlot v-else-if="points.length" :bounds="bounds" :points="points" :scale="scale" :label="label"
        :recorder-clock="displayOffset === undefined" :clock-offset="displayOffset" />
    </template>
  </ChannelPanel>
</template>
