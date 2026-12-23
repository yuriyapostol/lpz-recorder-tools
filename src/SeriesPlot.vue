<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { reduceLivePoints, type PlotPoint, type PlotPoints } from './core/channels/plot'

const props = defineProps<{
  points: PlotPoints
  durationMs?: number
  label: string
  formatTime: (time: number) => string
}>()
const { t, locale } = useI18n()
const canvas = ref<HTMLCanvasElement>()
const fixedTime = ref<number>()
const hoverFraction = ref<number>()
const plotInsets = { left: 67, right: 16, top: 14, bottom: 32 }
const pointAt = (index: number) => index >= 0 ? props.points.at(index) : undefined
const firstPoint = computed(() => pointAt(0))
const lastPoint = computed(() => pointAt(props.points.length - 1))
const overview = computed(() => !props.durationMs && props.points.length > 2000)
const drawnPoints = computed(() => {
  if (props.durationMs) return reduceLivePoints(props.points)
  const points: PlotPoint[] = []
  const count = Math.min(props.points.length, 2000)
  for (let index = 0; index < count; index++) {
    const point = pointAt(count < 2 ? 0 : Math.round(index * (props.points.length - 1) / (count - 1)))
    if (point) points.push(point)
  }
  return points
})
const endTime = computed(() => lastPoint.value?.end ?? lastPoint.value?.time)
const startTime = computed(() => props.durationMs && endTime.value !== undefined
  ? endTime.value - props.durationMs : firstPoint.value?.time)
const fixed = computed(() => {
  const time = fixedTime.value ?? endTime.value
  if (time !== undefined) return markerAt(time)
})
const hover = computed(() => {
  if (hoverFraction.value === undefined || startTime.value === undefined || endTime.value === undefined) return
  return markerAt(startTime.value + hoverFraction.value * (endTime.value - startTime.value))
})
const reading = computed(() => hover.value ?? fixed.value)
const numbers = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 6 }))
let observer: ResizeObserver | undefined

function draw() {
  const element = canvas.value
  const context = element?.getContext('2d')
  if (!element || !context) return
  const { width, height } = element.getBoundingClientRect()
  if (width < 120 || height < 80) return
  const scale = window.devicePixelRatio || 1
  element.width = Math.round(width * scale)
  element.height = Math.round(height * scale)
  context.scale(scale, scale)
  const style = getComputedStyle(element)
  const ink = element.parentElement ? getComputedStyle(element.parentElement).color : 'CanvasText'
  const line = style.getPropertyValue('--line').trim() || ink
  const accent = style.color
  const { left, top } = plotInsets
  const right = width - plotInsets.right, bottom = height - plotInsets.bottom
  const start = startTime.value, end = endTime.value
  if (start === undefined || end === undefined) return
  const duration = Math.max(1, end - start)
  const x = (time: number) => left + (time - start) / duration * (right - left)

  context.font = style.getPropertyValue('--plot-label-font').trim()
  context.textBaseline = 'middle'
  context.fillStyle = ink
  context.textAlign = 'left'
  const labelWidth = (right - left - 10) / 2
  context.fillText(props.formatTime(start), left, height - 12, labelWidth)
  context.textAlign = 'right'
  context.fillText(props.formatTime(end), right, height - 12, labelWidth)

  let minimum = Infinity, maximum = -Infinity
  for (const point of drawnPoints.value) {
    if (point.value === null) continue
    minimum = Math.min(minimum, point.value)
    maximum = Math.max(maximum, point.value)
  }
  if (minimum === Infinity) return
  if (minimum === maximum) {
    const margin = Math.max(0.001, Math.abs(minimum) * 0.05)
    minimum -= margin
    maximum += margin
  }
  const y = (value: number) => bottom - (value - minimum) / (maximum - minimum) * (bottom - top)
  context.strokeStyle = line
  for (let tick = 0; tick <= 4; tick++) {
    const value = minimum + (maximum - minimum) * tick / 4
    context.beginPath()
    context.moveTo(left, y(value))
    context.lineTo(right, y(value))
    context.stroke()
    context.fillText(numbers.value.format(value), left - 6, y(value), left - 10)
  }
  context.strokeStyle = accent
  context.fillStyle = accent
  context.lineWidth = 2.35
  context.beginPath()
  let previous: PlotPoint | undefined
  for (const point of drawnPoints.value) {
    if (point.value === null) {
      previous = undefined
      continue
    }
    const continuous = previous && !overview.value && !point.breakBefore && previous.unit === point.unit &&
      (previous.end === undefined || previous.end === point.time)
    if (continuous) context.lineTo(x(point.time), y(point.value))
    else context.moveTo(x(point.time), y(point.value))
    context.lineTo(x(point.end ?? point.time), y(point.value))
    previous = point
  }
  context.stroke()
  for (const point of drawnPoints.value) {
    if ((!overview.value && point.end !== undefined) || point.value === null) continue
    context.fillRect(x(point.time) - 1, y(point.value) - 1, 2, 2)
  }
  for (const [marker, dashed] of [[hover.value, true], [fixed.value, false]] as const) {
    if (!marker) continue
    context.strokeStyle = ink
    context.lineWidth = dashed ? 1 : 1.5
    context.setLineDash(dashed ? [5, 4] : [])
    context.beginPath()
    context.moveTo(x(marker.time), top)
    context.lineTo(x(marker.time), bottom)
    context.stroke()
  }
}

function markerAt(time: number) {
  if (startTime.value === undefined || time < startTime.value || endTime.value === undefined || time > endTime.value) return
  if (firstPoint.value && time < firstPoint.value.time) return { time, index: -1, point: undefined }
  let low = 0, high = props.points.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if ((pointAt(middle)?.time ?? Infinity) <= time) low = middle
    else high = middle - 1
  }
  const point = pointAt(low)
  const next = pointAt(low + 1)
  const inGap = point?.end !== undefined
    ? time >= point.end && time < endTime.value
    : !!point && !!next?.breakBefore && time > point.time
  return { time, index: low, point: inGap ? undefined : point }
}

function position(event: MouseEvent) {
  const rect = canvas.value?.getBoundingClientRect()
  if (!rect) return
  const x = event.clientX - rect.left, y = event.clientY - rect.top
  const { left, right, top, bottom } = plotInsets
  if (x < left || x > rect.width - right || y < top || y > rect.height - bottom) return
  if (rect.width - right - x <= 3) return 1
  return (x - left) / (rect.width - left - right)
}

function updateHover(event: PointerEvent) {
  hoverFraction.value = event.pointerType === 'touch' ? undefined : position(event)
}

function pinTime(time: number, index: number) {
  fixedTime.value = index === props.points.length - 1 ? undefined : time
}

function pin(event: MouseEvent) {
  const fraction = position(event)
  if (fraction === undefined || startTime.value === undefined || endTime.value === undefined) return
  const marker = markerAt(startTime.value + fraction * (endTime.value - startTime.value))
  if (marker) pinTime(marker.point?.time ?? marker.time, marker.index)
}

function pinBy(step: number) {
  hoverFraction.value = undefined
  const index = Math.min(props.points.length - 1, Math.max(0, (fixed.value?.index ?? 0) + step))
  const point = pointAt(index)
  if (point) pinTime(point.time, index)
}

onMounted(() => {
  observer = new ResizeObserver(draw)
  if (canvas.value) observer.observe(canvas.value)
  draw()
})
onUnmounted(() => observer?.disconnect())
watch(startTime, start => {
  if (fixedTime.value !== undefined && start !== undefined && fixedTime.value < start) fixedTime.value = undefined
})
watch([drawnPoints, startTime, locale, fixed, hover, canvas], draw, { flush: 'post' })
</script>

<template>
  <div class="series-plot">
    <canvas ref="canvas" :aria-label="label" role="img" tabindex="0" @click="pin"
      @pointermove="updateHover" @pointerleave="hoverFraction = undefined"
      @keydown.left.prevent="pinBy(-1)" @keydown.right.prevent="pinBy(1)" />
    <output v-if="reading" class="plot-reading">
      <span class="plot-reading-time">{{ formatTime(reading.point?.time ?? reading.time) }}</span>
      <span class="plot-reading-value">
        {{ reading.point?.value == null ? '—' : numbers.format(reading.point.value) }} {{ reading.point?.unit }}
      </span>
    </output>
    <p v-if="!overview && !drawnPoints.some(point => point.value !== null)">{{ t('plot.empty') }}</p>
  </div>
</template>
