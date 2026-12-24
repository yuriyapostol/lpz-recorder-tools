<script setup lang="ts">
import { useI18n } from 'vue-i18n'

const dynamic = defineModel<boolean>({ required: true })
const { t } = useI18n()
</script>

<template>
  <label class="plot-scale-toggle">
    <input v-model="dynamic" type="checkbox" />
    <span>{{ t('plot.dynamicScale') }}</span>
  </label>
</template>
