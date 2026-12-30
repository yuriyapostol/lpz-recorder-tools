<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import MaterialIcon from './MaterialIcon.vue'
import Select from './Select.vue'

const props = defineProps<{ label: string; hint?: string; disabled?: boolean }>()
const model = defineModel<string>({ required: true })
const { t, locale } = useI18n()
const id = useId()
const control = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const panel = ref<HTMLElement>()
const open = ref(false)
const nativePopover = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function'
const cursor = ref(new Date(0))
const day = ref('')
const partBounds = { year: [1, 9999], month: [1, 12], day: [1, 31], hour: [0, 23], minute: [0, 59], second: [0, 59] } as const
type Part = keyof typeof partBounds
const dateParts = ['year', 'month', 'day'] as const
const clockParts = ['hour', 'minute', 'second'] as const
const partsOrder = [...dateParts, ...clockParts] as const
const parts = ref(readParts(model.value))
const timeValues = computed(() => {
  const current = readParts(model.value)
  return clockParts.map(part => Number(current[part] || 0))
})
const partsLayout = computed(() => [
  ...(locale.value === 'uk' ? ['day', '.', 'month', '.', 'year'] : ['month', '/', 'day', '/', 'year']),
  ' ', 'hour', ':', 'minute', ':', 'second',
])

function todayKey() {
  const now = new Date()
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

const today = ref('')
const firstWeekday = computed(() => locale.value === 'uk' ? 1 : 0)
const dayFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'full', timeZone: 'UTC' }))
const monthNames = computed(() => {
  const format = new Intl.DateTimeFormat(locale.value, { month: 'long', timeZone: 'UTC' })
  return Array.from({ length: 12 }, (_, month) => format.format(new Date(Date.UTC(2024, month, 1))))
})
const weekdays = computed(() => {
  const format = new Intl.DateTimeFormat(locale.value, { weekday: 'short', timeZone: 'UTC' })
  return Array.from({ length: 7 }, (_, index) => format.format(new Date(Date.UTC(2024, 0, 7 + firstWeekday.value + index))))
})
const year = computed(() => cursor.value.getUTCFullYear())
const month = computed(() => cursor.value.getUTCMonth())
const cursorKey = computed(() => dateKey(cursor.value))
const weeks = computed(() => {
  const first = calendarDate(year.value, month.value, 1)
  const offset = (first.getUTCDay() - firstWeekday.value + 7) % 7
  const count = daysInMonth(year.value, month.value)
  return Array.from({ length: Math.ceil((offset + count) / 7) }, (_, row) => Array.from({ length: 7 }, (_, column) => {
    const number = row * 7 + column + 1 - offset
    if (number < 1 || number > count) return
    const date = calendarDate(year.value, month.value, number)
    return { number, key: dateKey(date), label: dayFormat.value.format(date) }
  }))
})
const invalid = computed(() => partsOrder.every(part => parts.value[part]) && !typedValue())

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function readParts(value: string): Record<Part, string> {
  const [year = '', month = '', day = '', hour = '', minute = '', second = value ? '00' : ''] = value.split(/[-T:]/)
  return { year, month, day, hour, minute, second }
}

function isPart(value: string): value is Part {
  return Object.hasOwn(partBounds, value)
}

function typedValue() {
  const { year, month, day, hour, minute, second } = parts.value
  if (year.length !== 4 || partsOrder.some(part => {
    const value = parts.value[part]
    const [min, max] = partBounds[part]
    return !value || Number(value) < min || Number(value) > max
  })) return ''
  const date = calendarDate(Number(year), Number(month) - 1, Number(day))
  if (date.getUTCDate() !== Number(day)) return ''
  return `${dateKey(date)}T${pad(Number(hour))}:${pad(Number(minute))}:${pad(Number(second))}`
}

function focusPart(input: HTMLInputElement, step: number) {
  const inputs = [...(control.value?.querySelectorAll('input') ?? [])]
  inputs[inputs.indexOf(input) + step]?.focus()
}

function focusFirstPart(event: MouseEvent) {
  if ((event.target as Element).closest('input, button')) return
  control.value?.querySelector('input')?.focus()
}

function editPart(part: Part, event: Event) {
  const input = event.target as HTMLInputElement
  const value = input.value.replace(/\D/g, '').slice(0, input.maxLength)
  input.value = parts.value[part] = value
  model.value = typedValue()
  if (value.length === input.maxLength && Number(value) >= partBounds[part][0] && Number(value) <= partBounds[part][1]) {
    focusPart(input, 1)
  }
}

function formatPart(part: Part) {
  const value = parts.value[part]
  if (part !== 'year' && value) parts.value[part] = value.padStart(2, '0')
}

function daysInMonth(year: number, month: number) {
  return calendarDate(year, month + 1, 0).getUTCDate()
}

function stepPart(part: Part, input: HTMLInputElement, step: number) {
  const [min, upperBound] = partBounds[part]
  const { year, month, day } = parts.value
  const dateReady = /^\d{4}$/.test(year) && Number(year) >= 1 && Number(month) >= 1 && Number(month) <= 12
  const max = part === 'day' && dateReady ? daysInMonth(Number(year), Number(month) - 1) : upperBound
  const value = input.value ? Number(input.value) + step : step === 1 ? min : max
  const wrapped = value < min ? max : value > max ? min : value
  parts.value[part] = String(wrapped).padStart(input.maxLength, '0')
  if ((part === 'year' || part === 'month') && dateReady && day) {
    const count = daysInMonth(Number(parts.value.year), Number(parts.value.month) - 1)
    parts.value.day = pad(Math.min(Number(day), count))
  }
  model.value = typedValue()
  void nextTick(() => input.select())
}

function onPartKey(part: Part, event: KeyboardEvent) {
  const input = event.target as HTMLInputElement
  const allSelected = input.selectionStart === 0 && input.selectionEnd === input.value.length
  if (event.altKey && event.key === 'ArrowDown') {
    event.preventDefault()
    void toggle()
  } else if (event.key === 'ArrowLeft' && (allSelected || input.selectionEnd === 0)) {
    event.preventDefault()
    focusPart(input, -1)
  } else if (event.key === 'ArrowRight' && (allSelected || input.selectionStart === input.value.length)) {
    event.preventDefault()
    focusPart(input, 1)
  } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault()
    stepPart(part, input, event.key === 'ArrowUp' ? 1 : -1)
  }
}

function calendarDate(year: number, month: number, day: number) {
  const date = new Date(0)
  date.setUTCFullYear(year, month, day)
  return date
}

function dateKey(date: Date) {
  return date.toISOString().slice(0, 10)
}

function moveMonth(targetYear: number, targetMonth: number, focus = false) {
  const first = calendarDate(targetYear, targetMonth, 1)
  if (first.getUTCFullYear() < 1 || first.getUTCFullYear() > 9999) return
  const count = daysInMonth(targetYear, targetMonth)
  cursor.value = calendarDate(targetYear, targetMonth, Math.min(cursor.value.getUTCDate(), count))
  if (focus) void focusDay()
  else selectDay(cursorKey.value)
}

function updateYear(event: Event) {
  const input = event.target as HTMLInputElement
  if (/^\d{1,4}$/.test(input.value)) moveMonth(Number(input.value), month.value)
  input.value = String(year.value)
}

function positionPanel() {
  if (!open.value || !panel.value || !control.value) return
  const rect = control.value.getBoundingClientRect()
  const viewport = window.visualViewport
  const viewportTop = viewport?.offsetTop ?? 0
  const viewportLeft = viewport?.offsetLeft ?? 0
  const viewportWidth = viewport?.width ?? document.documentElement.clientWidth
  const viewportHeight = viewport?.height ?? document.documentElement.clientHeight
  const gap = 4
  const inset = 8
  const above = Math.max(0, rect.top - viewportTop - gap - inset)
  const below = Math.max(0, viewportTop + viewportHeight - rect.bottom - gap - inset)
  panel.value.style.width = `${rect.width}px`
  panel.value.style.maxWidth = `${viewportWidth - 2 * inset}px`
  const contentHeight = panel.value.scrollHeight + 2
  const centered = Math.max(above, below) < contentHeight
  const useAbove = !centered && below < contentHeight
  panel.value.style.maxHeight = `${centered ? viewportHeight - 2 * inset : useAbove ? above : below}px`
  const { width, height } = panel.value.getBoundingClientRect()
  const top = centered ? viewportTop + (viewportHeight - height) / 2 : useAbove ? rect.top - gap - height : rect.bottom + gap
  panel.value.style.top = `${top}px`
  panel.value.style.left = `${Math.max(viewportLeft + inset, Math.min(rect.left, viewportLeft + viewportWidth - width - inset))}px`
}

async function focusDay() {
  await nextTick()
  panel.value?.querySelector<HTMLButtonElement>(`[data-date="${cursorKey.value}"]`)?.focus()
}

async function toggle() {
  if (open.value) {
    closePanel()
    return
  }
  today.value = todayKey()
  day.value = model.value.slice(0, 10) || today.value
  cursor.value = new Date(day.value + 'T00:00:00Z')
  trigger.value?.focus()
  await nextTick()
  open.value = true
  if (nativePopover) panel.value?.showPopover()
  await nextTick()
  positionPanel()
  await focusDay()
}

function onToggle() {
  if (nativePopover) open.value = panel.value?.matches(':popover-open') ?? false
}

function closePanel() {
  if (nativePopover) panel.value?.hidePopover()
  open.value = false
}

function dismissOutside(event: PointerEvent) {
  if (!nativePopover && open.value && event.target instanceof Node &&
    !control.value?.contains(event.target) && !panel.value?.contains(event.target)) closePanel()
}

function dismissOnEscape(event: KeyboardEvent) {
  if (!nativePopover && open.value && event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closePanel()
    trigger.value?.focus()
  }
}

function leave(event: FocusEvent) {
  if (event.relatedTarget && !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node)) {
    closePanel()
  }
}

function onDayKey(event: KeyboardEvent) {
  const weekday = (cursor.value.getUTCDay() - firstWeekday.value + 7) % 7
  const offsets: Record<string, number> = {
    ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday,
  }
  const offset = offsets[event.key]
  if (typeof offset === 'number') {
    event.preventDefault()
    const date = calendarDate(year.value, month.value, cursor.value.getUTCDate() + offset)
    if (date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999) cursor.value = date
    void focusDay()
  } else if (event.key === 'PageUp' || event.key === 'PageDown') {
    event.preventDefault()
    const step = (event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1)
    moveMonth(year.value, month.value + step, true)
  }
}

function selectDay(key: string) {
  day.value = key
  cursor.value = new Date(key + 'T00:00:00Z')
  commit(key, timeValues.value)
}

function selectTime(index: number, value: number) {
  const time = [...timeValues.value]
  time[index] = value
  commit(day.value, time)
}

function commit(date: string, time: number[]) {
  const value = `${date}T${time.map(pad).join(':')}`
  parts.value = readParts(value)
  model.value = value
}

watch(model, value => {
  if (value !== typedValue()) parts.value = readParts(value)
  if (open.value && value && value.slice(0, 10) !== day.value) {
    day.value = value.slice(0, 10)
    cursor.value = new Date(day.value + 'T00:00:00Z')
  }
})
watch(() => props.disabled, disabled => {
  if (disabled) closePanel()
})
watch(weeks, positionPanel, { flush: 'post' })
onMounted(() => {
  document.addEventListener('pointerdown', dismissOutside)
  document.addEventListener('keydown', dismissOnEscape, true)
  window.addEventListener('resize', positionPanel)
  window.visualViewport?.addEventListener('resize', positionPanel)
  window.visualViewport?.addEventListener('scroll', positionPanel)
  document.addEventListener('scroll', positionPanel, true)
})
onUnmounted(() => {
  document.removeEventListener('pointerdown', dismissOutside)
  document.removeEventListener('keydown', dismissOnEscape, true)
  window.removeEventListener('resize', positionPanel)
  window.visualViewport?.removeEventListener('resize', positionPanel)
  window.visualViewport?.removeEventListener('scroll', positionPanel)
  document.removeEventListener('scroll', positionPanel, true)
})
</script>

<template>
  <div @focusout="leave">
    <span :id="id + '-label'" class="field-label">
      {{ label }}<span v-if="hint" class="input-hint">&nbsp;{{ hint }}</span>
    </span>
    <div ref="control" class="date-time-control" role="group" :aria-labelledby="id + '-label'" @click="focusFirstPart"
      :data-disabled="disabled || undefined" :data-invalid="invalid || undefined">
      <div class="date-time-parts">
        <template v-for="(part, index) in partsLayout" :key="index">
          <span v-if="isPart(part)" class="date-time-segment" :class="{ 'date-time-year': part === 'year' }">
            <input type="text" inputmode="numeric" autocomplete="off" :data-part="part" :disabled="disabled"
              :maxlength="part === 'year' ? 4 : 2"
              :placeholder="dateParts.some(key => key === part) ? t('dateTime.placeholders.' + part) : '––'"
              :aria-label="t('dateTime.' + part)" :aria-invalid="invalid || undefined" :value="parts[part]"
              @focus="($event.target as HTMLInputElement).select()" @input="editPart(part, $event)"
              @blur="formatPart(part)" @keydown="onPartKey(part, $event)" />
            <span v-if="part === 'month'" class="date-time-month-placeholder" aria-hidden="true">
              {{ t('dateTime.placeholders.month') }}
            </span>
          </span>
          <span v-else aria-hidden="true" :class="{ 'date-time-gap': part === ' ' }">{{ part }}</span>
        </template>
      </div>
      <button ref="trigger" type="button" class="date-time-trigger" :disabled="disabled"
        :aria-label="t('dateTime.choose')" aria-haspopup="dialog"
        :aria-controls="id + '-picker'" :popovertarget="nativePopover ? id + '-picker' : undefined" :aria-expanded="open" @click.prevent="toggle">
        <MaterialIcon name="calendar_month" />
      </button>
    </div>
    <div :id="id + '-picker'" ref="panel" class="date-time-picker" role="dialog"
      :aria-labelledby="id + '-label'" :popover="nativePopover ? 'auto' : undefined" :hidden="!nativePopover && !open" tabindex="-1" @toggle="onToggle">
      <div class="calendar-content">
        <div class="calendar-heading">
          <div class="calendar-period calendar-year">
            <button type="button" class="date-step previous" :aria-label="t('dateTime.previousYear')"
              :disabled="year === 1" @click="moveMonth(year - 1, month)">
              <MaterialIcon name="expand_more" />
            </button>
            <input type="text" inputmode="numeric" maxlength="4" :aria-label="t('dateTime.year')" :value="year"
              @change="updateYear" @keydown.enter.prevent="updateYear" />
            <button type="button" class="date-step next" :aria-label="t('dateTime.nextYear')"
              :disabled="year === 9999" @click="moveMonth(year + 1, month)">
              <MaterialIcon name="expand_more" />
            </button>
          </div>
          <div class="calendar-period">
            <button type="button" class="date-step previous" :aria-label="t('dateTime.previousMonth')"
              :disabled="year === 1 && month === 0" @click="moveMonth(year, month - 1)">
              <MaterialIcon name="expand_more" />
            </button>
            <Select :model-value="month" :aria-label="t('dateTime.month')" @update:model-value="moveMonth(year, $event)">
              <option v-for="(name, index) in monthNames" :key="index" :value="index">{{ name }}</option>
            </Select>
            <button type="button" class="date-step next" :aria-label="t('dateTime.nextMonth')"
              :disabled="year === 9999 && month === 11" @click="moveMonth(year, month + 1)">
              <MaterialIcon name="expand_more" />
            </button>
          </div>
        </div>
        <div role="grid" :aria-label="monthNames[month] + ' ' + year">
          <div role="row" class="calendar-week">
            <span v-for="name in weekdays" :key="name" role="columnheader">{{ name }}</span>
          </div>
          <div v-for="(week, index) in weeks" :key="index" role="row" class="calendar-week">
            <div v-for="(entry, column) in week" :key="column" role="gridcell"
              :aria-selected="entry ? entry.key === day : undefined">
              <button v-if="entry" type="button" class="calendar-day" :data-date="entry.key"
                :tabindex="entry.key === cursorKey ? 0 : -1" :aria-label="entry.label"
                :aria-current="entry.key === today ? 'date' : undefined"
                @click="selectDay(entry.key)" @keydown="onDayKey">{{ entry.number }}</button>
            </div>
          </div>
        </div>
        <fieldset class="calendar-time">
          <legend>{{ t('dateTime.time') }}</legend>
          <template v-for="(key, index) in clockParts" :key="key">
            <span v-if="index" aria-hidden="true">:</span>
            <Select :model-value="timeValues[index]" :aria-label="t('dateTime.' + key)"
              @update:model-value="selectTime(index, $event)">
              <option v-for="number in partBounds[key][1] + 1" :key="number" :value="number - 1">{{ pad(number - 1) }}</option>
            </Select>
          </template>
        </fieldset>
      </div>
    </div>
  </div>
</template>

<style scoped>
.date-time-control {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: .25rem;
  padding-inline-start: .625rem;
  border: 1px solid var(--field-border);
  border-radius: .375rem;
  background: Field;
  color: FieldText;
  font-variant-numeric: tabular-nums;
}
.date-time-control:not([data-disabled]):hover { border-color: CanvasText; }
.date-time-control:is(:focus-within, :has([aria-expanded="true"])) {
  border-color: Highlight;
  outline: 1px solid Highlight;
}
.date-time-control[data-disabled] { opacity: .6; }
.date-time-control[data-invalid] { border-color: var(--invalid-border); }
.date-time-parts { display: flex; align-items: baseline; white-space: nowrap; }
.date-time-parts > * { flex: none; }
.date-time-gap { width: .5rem; }
.date-time-segment { position: relative; width: 2.25ch; }
.date-time-segment.date-time-year { width: 4.25ch; }
.date-time-parts input {
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  text-align: start;
  font-variant-numeric: tabular-nums;
}
.date-time-parts input::placeholder { color: GrayText; opacity: 1; }
.date-time-parts input[data-part="month"]::placeholder { color: transparent; }
.date-time-month-placeholder {
  position: absolute;
  inset-block-start: 0;
  inset-inline-start: 0;
  color: GrayText;
  visibility: hidden;
  pointer-events: none;
  transform: scaleX(.72);
  transform-origin: left;
}
.date-time-month-placeholder:lang(uk) { transform: scaleX(.85); }
.date-time-parts input:placeholder-shown + .date-time-month-placeholder { visibility: visible; }
.date-time-parts input:focus { outline: none; }
.date-time-trigger {
  display: grid;
  place-items: center;
  min-height: 2.5rem;
  padding: .5rem;
  border: 0;
  background: transparent;
  color: inherit;
}
.date-time-picker[hidden] { display: none; }
.date-time-picker {
  z-index: 2;
  position: fixed;
  inset: auto;
  container-type: inline-size;
  margin: 0;
  padding: .75rem .375rem;
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--line);
  border-radius: .5rem;
  background: Canvas;
  color: CanvasText;
  box-shadow: var(--dropdown-shadow);
}
.date-time-picker:focus { outline: none; }
.calendar-content {
  --step-width: clamp(1.125rem, 8cqw, 1.625rem);
  --step-gap: .25rem;
  --outer-step: calc(var(--step-width) + var(--step-gap));
  width: min(18.375rem, calc(100% - 2 * var(--outer-step)));
  margin-inline: auto;
}
.calendar-heading {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: .5rem;
  margin-inline: calc(-1 * var(--outer-step));
}
.calendar-period {
  display: grid;
  grid-template-columns: var(--step-width) minmax(0, 1fr) var(--step-width);
  gap: var(--step-gap);
}
.calendar-year { grid-template-columns: var(--step-width) clamp(3.25rem, 18cqw, 3.875rem) var(--step-width); }
.calendar-heading input { text-align: center; padding-inline: .25rem; }
.calendar-heading :deep(select) { padding-inline: .5rem 1.75rem; }
.date-step {
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
}
.date-step:enabled:is(:hover, :focus-visible) { background: var(--hover-background); }
.date-step:disabled { opacity: .4; }
.previous .material-icon { transform: rotate(90deg); }
.next .material-icon { transform: rotate(-90deg); }
.calendar-week {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: .125rem;
  text-align: center;
}
.calendar-week [role="columnheader"] { padding-block: .375rem; font-size: .8rem; }
.calendar-day {
  width: min(100%, 2.125rem);
  height: 2.125rem;
  padding: 0;
  border-color: transparent;
  border-radius: 50%;
  background: transparent;
  color: inherit;
  font-variant-numeric: tabular-nums;
}
.calendar-day[aria-current="date"] { border-color: var(--line); }
.calendar-day:hover { background: var(--calendar-hover); }
[aria-selected="true"] .calendar-day { background: Highlight; color: HighlightText; }
.calendar-time {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: .5rem;
  min-inline-size: 0;
  margin: .5rem 0 0;
  padding: .25rem 0 0;
  border: 0;
}
.calendar-time legend { font-weight: 500; }
.calendar-time :deep(select) { font-variant-numeric: tabular-nums; padding-inline: .625rem 1.75rem; }
@supports (appearance: base-select) and selector(::picker(select)) {
  .calendar-time :deep(select::picker(select)) {
    max-block-size: min(12rem, 40dvh);
    position-try-fallbacks: flip-block;
  }
}
</style>
