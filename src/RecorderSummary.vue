<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { recorderDetailFields } from './locales/recorder-details'

defineProps<{ title: string; details: ReturnType<typeof recorderDetailFields> }>()
const { t } = useI18n()
</script>

<template>
  <div class="recorder-summary">
    <h2>{{ title }}</h2>
    <p v-if="details.length">
      <template v-for="(detail, index) in details" :key="detail.label">
        <span v-if="index" class="recorder-detail-separator" aria-hidden="true">|</span>
        <span class="recorder-detail-label">{{ t(detail.label) }}</span> {{ detail.value }}
      </template>
    </p>
  </div>
</template>
