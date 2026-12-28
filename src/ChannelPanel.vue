<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import MaterialIcon from './MaterialIcon.vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  number: string
  name: string
  archiveId?: boolean
  recorder?: { id?: string; collapsedChannels?: string[] }
}>()
const emit = defineEmits<{ collapse: [id: string, channels: string[]] }>()
const { t } = useI18n()
const id = useId()
const localCollapsed = ref(false)
const key = computed(() => props.number || props.name)
const numberLabel = computed(() => props.number
  ? t(props.archiveId ? 'plot.archiveChannelId' : 'plot.channelNumber', { number: props.number }) : '')
const label = computed(() => [numberLabel.value, props.name].filter(Boolean).join(' — ') || t('name'))
const collapsed = computed(() => props.recorder?.id
  ? props.recorder.collapsedChannels?.includes(key.value) ?? false : localCollapsed.value)

function toggle() {
  if (!props.recorder?.id) {
    localCollapsed.value = !localCollapsed.value
    return
  }
  const channels = new Set(props.recorder.collapsedChannels)
  if (collapsed.value) channels.delete(key.value)
  else channels.add(key.value)
  emit('collapse', props.recorder.id, [...channels])
}
</script>

<template>
  <article class="channel-panel">
    <h3>
      <button type="button" class="channel-toggle" :aria-label="label"
        :aria-expanded="!collapsed" :aria-controls="id" @click="toggle">
        <MaterialIcon name="expand_more" />
      </button>
      <span>{{ name || t('name') }} <small v-if="numberLabel" class="plot-reading-label channel-number">{{ numberLabel }}</small></span>
    </h3>
    <div class="channel-actions">
      <slot name="actions" :label="label" :collapsed="collapsed" />
    </div>
    <div :id="id" class="channel-content" :hidden="collapsed">
      <slot v-if="!collapsed" :label="label" />
    </div>
  </article>
</template>
