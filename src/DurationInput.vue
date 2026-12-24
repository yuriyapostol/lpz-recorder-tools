<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import Input from './Input.vue'
import Select from './Select.vue'
import { secondsPerDay, units, type Duration } from './core/channels/duration'

defineProps<{ id: string; label: string }>()
const model = defineModel<Duration>({ required: true })
const { t } = useI18n()
</script>

<template>
  <div class="duration-input">
    <Input :id="id" :label="label" type="number" min="1" :max="secondsPerDay / model.unit" step="1" required
      :model-value="model.amount" @update:model-value="model = { ...model, amount: $event }" />
    <Select :id="id + '-unit'" :aria-label="t('timeUnit', { label })"
      :model-value="model.unit" @update:model-value="model = { ...model, unit: $event }">
      <option v-for="unit in units" :key="unit" :value="unit">{{ t(`units.${unit}`) }}</option>
    </Select>
  </div>
</template>
