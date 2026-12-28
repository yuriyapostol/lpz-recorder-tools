<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useRecorderTime } from './use-recorder-time'
import type { recorderDetailFields } from './locales/recorder-details'

const props = defineProps<{ title: string; details: ReturnType<typeof recorderDetailFields>; clockOffset?: number }>()
const { t } = useI18n()
const recorderTime = useRecorderTime(() => props.clockOffset)
</script>

<template>
  <div class="recorder-summary">
    <h2>{{ title }}</h2>
    <p>
      <template v-for="(detail, index) in details" :key="detail.label">
        <span v-if="index" class="recorder-detail-separator" aria-hidden="true">|</span>
        <span class="recorder-detail-label">{{ t(detail.label) }}</span> {{ detail.value }}
      </template>
      <span v-if="details.length" class="recorder-detail-separator" aria-hidden="true">|</span>
      <span class="recorder-detail-label">{{ t('archive.recorderTime') }}</span> {{ recorderTime }}
    </p>
  </div>
</template>
