<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { LiveChannel } from './core/channels/live-channel'

const { snapshot } = defineProps<{
  snapshot: { receivedAt: Date; channels: LiveChannel[] }
  stale: boolean
}>()
const { t, locale } = useI18n()
const receivedTime = computed(() =>
  new Date(Math.round(snapshot.receivedAt.getTime() / 1000) * 1000).toLocaleString(locale.value, {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }),
)
</script>

<template>
  <section aria-labelledby="channel-heading">
    <div class="row">
      <h2 id="channel-heading">{{ t('channels') }} ({{ snapshot.channels.length }})</h2>
      <time :datetime="snapshot.receivedAt.toISOString()">
        {{ t('lastRead', { time: receivedTime }) }}
      </time>
    </div>

    <p v-if="stale" role="status">{{ t('stale') }}</p>
    <div v-if="snapshot.channels.length" class="table-wrap">
      <table :aria-label="t('channels')">
        <thead>
          <tr>
            <th scope="col">{{ t('number') }}</th>
            <th scope="col">{{ t('name') }}</th>
            <th scope="col">{{ t('value') }}</th>
            <th scope="col">{{ t('unit') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(channel, rowIndex) in snapshot.channels" :key="rowIndex">
            <td>{{ channel.number || '—' }}</td>
            <th scope="row">{{ channel.name || '—' }}</th>
            <td class="channel-value">{{ channel.value || '—' }}</td>
            <td>{{ channel.unit || '—' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else>{{ t('empty') }}</p>
  </section>
</template>
