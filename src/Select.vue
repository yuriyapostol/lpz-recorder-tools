<script setup lang="ts" generic="T extends string | number">
import { useId } from 'vue'

const labelId = useId()
defineOptions({ inheritAttrs: false })
defineProps<{ label?: string }>()
const model = defineModel<T>({ required: true })
</script>

<template>
  <div>
    <span v-if="label" :id="labelId" class="field-label">{{ label }}</span>
    <select v-bind="$attrs" v-model="model" :aria-labelledby="label ? labelId : undefined">
      <slot />
    </select>
  </div>
</template>
