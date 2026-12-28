<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Dialog from './Dialog.vue'
import Input from './Input.vue'
import DurationInput from './DurationInput.vue'
import PlotScaleToggle from './PlotScaleToggle.vue'
import { parseRecorderAddress, recorderAddress } from './api/recorder-address'
import { RecorderError } from './api/recorder-error'
import { defaultPeriodSeconds, duration, toSeconds } from './core/channels/duration'
import { liveIntervalSeconds } from './core/channels/live-polling'
import type { RecorderProfile } from './storage/recorder-preferences'

const props = defineProps<{
  address: string
  profile?: RecorderProfile
  isDemo: boolean
  storageIssue: boolean
  dynamicScale: boolean
}>()
const emit = defineEmits<{ save: [settings: Omit<RecorderProfile, 'id'>, dynamicScale: boolean]; remove: [] }>()
const { t } = useI18n()
const dialog = ref<InstanceType<typeof Dialog>>()
const name = ref('')
const address = ref('')
const period = ref(duration(defaultPeriodSeconds))
const interval = ref(duration(liveIntervalSeconds))
const addressInvalid = ref(false)
const dynamicScale = ref(props.dynamicScale)

function showModal() {
  name.value = props.profile?.name ?? ''
  address.value = props.address
  interval.value = duration(props.profile?.refreshIntervalSeconds ?? liveIntervalSeconds, props.profile?.intervalUnit)
  period.value = duration(props.profile?.periodSeconds ?? defaultPeriodSeconds, props.profile?.periodUnit)
  addressInvalid.value = false
  dynamicScale.value = props.dynamicScale
  dialog.value?.showModal()
}

function save() {
  const refreshIntervalSeconds = toSeconds(interval.value)
  const periodSeconds = toSeconds(period.value)
  if (!refreshIntervalSeconds || !periodSeconds) return
  let origin = props.address
  if (!props.isDemo) {
    try {
      origin = recorderAddress(parseRecorderAddress(address.value))
    } catch (failure) {
      if (!(failure instanceof RecorderError)) throw failure
      addressInvalid.value = true
      return
    }
  }
  emit('save', {
    origin, name: name.value.trim(), refreshIntervalSeconds, periodSeconds,
    intervalUnit: interval.value.unit, periodUnit: period.value.unit,
  }, dynamicScale.value)
}

defineExpose({ showModal, close: () => dialog.value?.close() })
</script>

<template>
  <Dialog ref="dialog" :title="t('recorderSettings')" :submit-label="t('save')" :disabled="!address.trim()" @submit="save">
    <Input id="profile-address" v-model="address" :label="t('address')" :readonly="isDemo"
      inputmode="url" autocomplete="off" spellcheck="false"
      :error="addressInvalid ? t('errors.invalidAddress') : undefined" @input="addressInvalid = false" />
    <Input id="profile-name" v-model="name" :label="t('recorderName')" :hint="t('optional')" maxlength="100" />
    <DurationInput id="profile-interval" v-model="interval" :label="t('refreshInterval')" />
    <DurationInput id="profile-period" v-model="period" :label="t('plot.period')" />
    <PlotScaleToggle v-model="dynamicScale" />
    <p v-if="storageIssue" class="status-message" data-tone="warning" role="alert">{{ t('storageIssue') }}</p>
    <template #actions>
      <button v-if="profile && !isDemo" type="button" @click="emit('remove')">{{ t('remove') }}</button>
    </template>
  </Dialog>
</template>
