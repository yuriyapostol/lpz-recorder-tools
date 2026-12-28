import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { dateTimeFields } from './locales/date-format'

export function useRecorderTime(clockOffset: () => number | undefined) {
  const { locale } = useI18n()
  const formatter = computed(() => new Intl.DateTimeFormat(locale.value, { ...dateTimeFields, timeZone: 'UTC' }))
  const now = ref(Date.now())

  onMounted(() => {
    watch(clockOffset, (offset, _, onCleanup) => {
      if (offset === undefined) return
      now.value = Date.now()
      const timer = setInterval(() => { now.value = Date.now() }, 1000)
      onCleanup(() => clearInterval(timer))
    }, { immediate: true })
  })

  return computed(() => {
    const offset = clockOffset()
    return offset === undefined ? '—' : formatter.value.format(now.value + offset * 1000)
  })
}
