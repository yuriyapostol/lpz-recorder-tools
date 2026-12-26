<script setup lang="ts">
import { computed, useId } from 'vue'
import MaterialIcon from './MaterialIcon.vue'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ label: string; hint?: string; id?: string; error?: string; type?: string }>()
const model = defineModel<string | number>({ required: true })
const id = props.id ?? useId()
const toggle = computed(() => props.type === 'checkbox' || props.type === 'radio')
</script>

<template>
  <div>
    <component :is="toggle ? 'label' : 'span'" class="field-label" :id="id + '-label'" :for="toggle ? id : undefined">
      {{ label }}<span v-if="hint" class="input-hint">&nbsp;{{ hint }}</span>
    </component>
    <div class="input-control">
      <input v-bind="$attrs" :id="id" v-model="model" :type="type ?? 'text'"
        :aria-labelledby="toggle ? undefined : id + '-label'"
        :aria-invalid="error ? true : undefined" :aria-describedby="error ? id + '-error' : undefined" />
      <MaterialIcon v-if="type === 'datetime-local'" name="calendar_month" class="calendar-icon" />
    </div>
    <p v-if="error" :id="id + '-error'" class="status-message" data-tone="error" role="alert">{{ error }}</p>
  </div>
</template>
