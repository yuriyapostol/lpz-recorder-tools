<script setup lang="ts">
import Input from './Input.vue'

defineProps<{ label: string }>()
const model = defineModel<string>({ required: true })
</script>

<template>
  <Input v-model="model" :label="label" type="datetime-local" step="1" required />
</template>
