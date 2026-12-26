<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import MaterialIcon from './MaterialIcon.vue'

const props = defineProps<{
  id: string
  value: string
  options: readonly { id?: string; origin: string; name: string }[]
  selectedId?: string
  labelledBy?: string
  invalid?: boolean
  describedBy?: string
  disabled?: boolean
}>()
const emit = defineEmits<{ change: [value: string, id?: string] }>()
const { t } = useI18n()
const input = ref<HTMLInputElement>()
const expanded = ref(false)
const active = ref(-1)

function close() {
  expanded.value = false
  active.value = -1
}

function choose(option: (typeof props.options)[number]) {
  emit('change', option.origin, option.id)
  close()
  input.value?.focus()
}

function move(step: number) {
  const count = props.options.length
  if (!count) return
  expanded.value = true
  active.value = active.value < 0 ? (step > 0 ? 0 : count - 1) : (active.value + step + count) % count
  document.getElementById(`${props.id}-option-${active.value}`)?.scrollIntoView({ block: 'nearest' })
}

function accept(event: KeyboardEvent) {
  const option = props.options[active.value]
  if (!expanded.value || !option) return
  event.preventDefault()
  choose(option)
}

function toggle() {
  input.value?.focus()
  if (expanded.value) close()
  else expanded.value = props.options.length > 0
}

function escape(event: KeyboardEvent) {
  if (!expanded.value) return
  event.preventDefault()
  event.stopPropagation()
  close()
}

defineExpose({ close })
</script>

<template>
  <div class="recorder-input">
    <input :id="id" ref="input" :value="value" role="combobox" :aria-labelledby="labelledBy"
      :aria-label="labelledBy ? undefined : t('recorder')"
      :aria-controls="id + '-options'" :aria-expanded="expanded"
      :aria-activedescendant="active >= 0 ? id + '-option-' + active : undefined"
      :aria-invalid="invalid || undefined" :aria-describedby="describedBy" :disabled="disabled"
      inputmode="url" autocomplete="off" spellcheck="false" placeholder="http://recorder.local"
      @input="emit('change', ($event.target as HTMLInputElement).value); close()"
      @click="expanded = options.length > 0" @blur="close()" @keydown.down.prevent="move(1)"
      @keydown.up.prevent="move(-1)" @keydown.esc="escape" @keydown.enter="accept" />
    <button type="button" tabindex="-1" :aria-label="t('recorder')" :aria-expanded="expanded"
      :disabled="disabled || !options.length" @mousedown.prevent @click="toggle">
      <MaterialIcon name="expand_more" />
    </button>
    <ul v-show="expanded" :id="id + '-options'" class="recorder-options" role="listbox" :aria-label="t('recorder')">
      <li v-for="(item, index) in options" :id="id + '-option-' + index" :key="item.id ?? item.origin" role="option"
        :aria-selected="selectedId ? item.id === selectedId : item.origin === value" :class="{ active: index === active }"
        @mousedown.prevent @click="choose(item)">
        <strong v-if="item.name">{{ item.name }} — </strong>{{ item.origin }}
      </li>
    </ul>
  </div>
</template>
