<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'

const props = defineProps<{
  text: string
  tone: 'neutral' | 'info' | 'success' | 'warning' | 'error'
  datetime?: string
}>()

const content = ref<HTMLElement>()
const truncated = ref(false)
const expanded = ref(false)

function measure() {
  const element = content.value
  if (element?.clientWidth && !expanded.value) {
    truncated.value = element.scrollWidth > element.clientWidth
  }
}

function toggle() {
  if (expanded.value) {
    expanded.value = false
  } else if (content.value && content.value.scrollWidth > content.value.clientWidth) {
    expanded.value = true
  }
}

watch(() => props.text, () => {
  // Keep the same timestamp message open as new readings arrive.
  if (!props.datetime) expanded.value = false
})
watch([() => props.text, expanded], measure, { flush: 'post' })
watch(content, (element, _, onCleanup) => {
  if (!element) return
  const observer = new ResizeObserver(measure)
  observer.observe(element)
  onCleanup(() => observer.disconnect())
  measure()
}, { flush: 'post' })
onMounted(() => { void document.fonts?.ready.then(measure) })
</script>

<template>
  <p class="status-message" :data-tone="tone">
    <component :is="truncated ? 'button' : 'span'" class="status-message-content"
      :type="truncated ? 'button' : undefined" :aria-expanded="truncated ? expanded : undefined"
      @click="truncated && toggle()">
      <component :is="datetime ? 'time' : 'span'" ref="content" class="status-message-text" :datetime="datetime">
        {{ text }}
      </component>
    </component>
  </p>
</template>
