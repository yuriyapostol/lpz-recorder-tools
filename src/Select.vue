<script setup lang="ts" generic="T extends string | number">
import { useId } from 'vue'
import MaterialIcon from './MaterialIcon.vue'

const labelId = useId()
defineOptions({ inheritAttrs: false })
defineProps<{ label?: string }>()
const model = defineModel<T>({ required: true })
</script>

<template>
  <div>
    <span v-if="label" :id="labelId" class="field-label">{{ label }}</span>
    <div class="select-control">
      <select v-bind="$attrs" v-model="model" :aria-labelledby="label ? labelId : undefined">
        <slot />
      </select>
      <MaterialIcon name="expand_more" />
    </div>
  </div>
</template>
