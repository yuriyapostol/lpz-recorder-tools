<script setup lang="ts">
import { ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import MaterialIcon from './MaterialIcon.vue'

defineProps<{ title: string; submitLabel?: string; disabled?: boolean }>()
const emit = defineEmits<{ submit: []; cancel: [] }>()
const { t } = useI18n()
const titleId = useId()
const dialog = ref<HTMLDialogElement>()
let startedOutside = false

function showModal() {
  startedOutside = false
  dialog.value?.showModal()
}

function close() {
  dialog.value?.close()
}

function cancel() {
  close()
  emit('cancel')
}

defineExpose({ showModal, close })
</script>

<template>
  <dialog ref="dialog" :aria-labelledby="titleId" @cancel.prevent="cancel"
    @pointerdown="startedOutside = $event.target === dialog" @click.self="startedOutside && cancel()">
    <form @submit.prevent="emit('submit')">
      <div class="dialog-heading">
        <h2 :id="titleId">{{ title }}</h2>
        <slot name="subtitle" />
        <button type="button" class="dialog-close" :aria-label="t('close')" @click="cancel">
          <MaterialIcon name="close" />
        </button>
      </div>
      <slot />
      <div v-if="submitLabel" class="row">
        <slot name="actions" />
        <button type="submit" :disabled="disabled">{{ submitLabel }}</button>
      </div>
    </form>
  </dialog>
</template>
