<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { resetMarkers, usePlotMarkers } from './plot-markers'
import { orderedRange, plotExtrema, plotScale, reduceLivePoints, type PlotPoint, type PlotPoints, type PlotScale } from './core/channels/plot'

const props = defineProps<{
  points: PlotPoints
  durationMs?: number
  bounds?: { start: number; end: number }
  label: string
  recorderClock?: boolean
  scale?: PlotScale
}>()
const { t, locale } = useI18n()
const canvas = ref<HTMLCanvasElement>()
const markers = usePlotMarkers()
const hoverFraction = ref<number>()
const plotInsets = { left: 67, right: 16, top: 14, bottom: 32 }
const pointAt = (index: number) => index >= 0 ? props.points.at(index) : undefined
const firstPoint = computed(() => pointAt(0))
const lastPoint = computed(() => pointAt(props.points.length - 1))
const overview = computed(() => !props.durationMs && props.points.length > 2000)
const livePoints = computed(() => props.durationMs ? reduceLivePoints(props.points) : undefined)
const extrema = computed(() => plotExtrema(livePoints.value ?? props.points))
const valueScale = computed(() => plotScale(extrema.value, props.scale))
const drawnPoints = computed(() => {
  if (livePoints.value) return livePoints.value
  const points: PlotPoint[] = []
  const count = Math.min(props.points.length, 2000)
  for (let index = 0; index < count; index++) {
    const point = pointAt(count < 2 ? 0 : Math.round(index * (props.points.length - 1) / (count - 1)))
    if (point) points.push(point)
  }
  if (overview.value) {
    for (const { minimum, maximum } of extrema.value) points.push(minimum, maximum)
  }
  return points
})
const endTime = computed(() => props.bounds?.end ?? lastPoint.value?.end ?? lastPoint.value?.time)
const startTime = computed(() => props.durationMs && endTime.value !== undefined
  ? endTime.value - props.durationMs : props.bounds?.start ?? firstPoint.value?.time)
const fixed = computed(() => {
  const time = markers.selection?.end ?? markers.fixed ?? endTime.value
  if (time !== undefined) return markerAt(time, markers.selection?.start)
})
const hover = computed(() => {
  if (markers.hover !== undefined) return markerAt(markers.hover)
})
const reading = computed(() => hover.value ?? fixed.value)
const selectedExtrema = computed(() => markers.selection ? plotExtrema(props.points, markers.selection) : extrema.value)
const highlight = computed(() => markers.preview ?? markers.selection)
const metrics = computed(() => {
  const current = reading.value
  const marked = !!markers.selection || markers.hover !== undefined || markers.fixed !== undefined
  const groups = markers.selection ? (selectedExtrema.value.length ? selectedExtrema.value : [undefined]) : []
  return [
    { label: t(marked ? 'plot.marker' : 'plot.current'), point: current?.point, time: current?.point?.time ?? current?.time },
    ...groups.flatMap(group => [
      { label: t('plot.minimum'), point: group?.minimum, time: group?.minimum.time },
      { label: t('plot.maximum'), point: group?.maximum, time: group?.maximum.time },
    ]),
  ]
})
const numbers = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 6 }))
const dates = computed(() => new Intl.DateTimeFormat(locale.value, {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  // LPR stores wall-clock fields. Display those fields without shifting to the browser's zone.
  timeZone: props.recorderClock ? 'UTC' : undefined,
}))
function formatTime(time: number) {
  const date = new Date(Math.round(time / 1000) * 1000)
  return Number.isFinite(date.getTime()) ? dates.value.format(date) : '—'
}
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
  if (!highlight.value) {
    const labelWidth = (right - left - 10) / 2
    context.textAlign = 'left'
    context.fillText(formatTime(start), left, height - 12, labelWidth)
    context.textAlign = 'right'
    context.fillText(formatTime(end), right, height - 12, labelWidth)
  }
  context.textAlign = 'right'

  if (highlight.value) {
    const leftEdge = x(Math.max(start, highlight.value.start))
    const rightEdge = x(Math.min(end, highlight.value.end))
    context.save()
    context.fillStyle = accent
    context.globalAlpha = .16
    context.fillRect(leftEdge, top, rightEdge - leftEdge, bottom - top)
    context.globalAlpha = .8
    context.fillRect(leftEdge, top, 1, bottom - top)
    context.fillRect(rightEdge, top, 1, bottom - top)
    context.restore()
  }

  const range = valueScale.value
  if (!range) {
    drawMarkers(context, ink, x, top, bottom)
    return
  }
  const { minimum, maximum } = range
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
  drawMarkers(context, ink, x, top, bottom)
}

function drawMarkers(context: CanvasRenderingContext2D, ink: string, x: (time: number) => number, top: number, bottom: number) {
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

function markerAt(time: number, selectionStart?: number) {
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
    ? time >= point.end && (time !== endTime.value || time !== point.end)
    : !!point && !!next?.breakBefore && time > point.time
  const beforeSelection = selectionStart !== undefined && point && point.end === undefined && point.time < selectionStart
  return { time, index: low, point: inGap || beforeSelection ? undefined : point }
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

let drag: { pointer: number; x: number; time: number } | undefined

function selectionTime(fraction: number) {
  const start = startTime.value!, end = endTime.value!
  const time = start + fraction * (end - start)
  if (fraction === 0 || fraction === 1) return time
  const step = !props.durationMs && end - start >= 1000 ? 1000 : 1
  return Math.max(start, Math.min(end, Math.round(time / step) * step))
}

function begin(event: PointerEvent) {
  const fraction = position(event)
  const start = startTime.value, end = endTime.value
  if (event.button !== 0 || !event.isPrimary || fraction === undefined || start === undefined || end === undefined) return
  canvas.value?.setPointerCapture(event.pointerId)
  drag = { pointer: event.pointerId, x: event.clientX, time: selectionTime(fraction) }
}

function updateHover(event: PointerEvent) {
  if (drag && drag.pointer !== event.pointerId) return
  hoverFraction.value = event.pointerType === 'touch' ? undefined : position(event)
  syncHover()
  if (drag) {
    const rect = canvas.value!.getBoundingClientRect()
    const width = rect.width - plotInsets.left - plotInsets.right
    const fraction = Math.max(0, Math.min(1, (event.clientX - rect.left - plotInsets.left) / width))
    markers.preview = Math.abs(event.clientX - drag.x) < 4
      ? undefined : orderedRange(Math.max(startTime.value!, drag.time), selectionTime(fraction))
  }
}

function finish(event: PointerEvent) {
  if (!drag || drag.pointer !== event.pointerId) return
  updateHover(event)
  const range = markers.preview
  drag = undefined
  markers.preview = markers.selection = markers.fixed = undefined
  if (range && range.start < range.end) markers.selection = range
  else pin(event)
}

function cancelDrag() {
  if (drag) markers.preview = undefined
  drag = undefined
  leave()
}

function clearSelection() {
  cancelDrag()
  resetMarkers(markers)
}

function syncHover() {
  const fraction = hoverFraction.value
  const start = startTime.value, end = endTime.value
  markers.hover = fraction === undefined || start === undefined || end === undefined
    ? undefined : start + fraction * (end - start)
}

function leave() {
  if (hoverFraction.value !== undefined) {
    hoverFraction.value = undefined
    markers.hover = undefined
  }
}

function pinTime(time: number, index: number) {
  const last = lastPoint.value
  const follow = last && index === props.points.length - 1 && time >= last.time && (last.end ?? last.time) === endTime.value
  markers.fixed = follow ? undefined : time
}

function pin(event: MouseEvent) {
  const fraction = position(event)
  if (fraction === undefined || startTime.value === undefined || endTime.value === undefined) return
  const marker = markerAt(startTime.value + fraction * (endTime.value - startTime.value))
  if (marker) pinTime(marker.point?.time ?? marker.time, marker.index)
}

function pinBy(step: number) {
  leave()
  markers.hover = markers.selection = undefined
  const index = Math.min(props.points.length - 1, Math.max(0, (fixed.value?.index ?? 0) + step))
  const point = pointAt(index)
  if (point) pinTime(point.time, index)
}

onMounted(() => {
  observer = new ResizeObserver(draw)
  if (canvas.value) observer.observe(canvas.value)
  draw()
})
onUnmounted(() => {
  cancelDrag()
  observer?.disconnect()
})
watch(startTime, start => {
  if (markers.selection && start !== undefined && markers.selection.start < start) {
    markers.selection = markers.selection.end < start ? undefined : { start, end: markers.selection.end }
  }
  if (markers.fixed !== undefined && start !== undefined && markers.fixed < start) markers.fixed = undefined
  if (hoverFraction.value !== undefined) syncHover()
}, { immediate: true })
watch([drawnPoints, valueScale, startTime, dates, fixed, hover, highlight, canvas], draw, { flush: 'post' })
</script>

<template>
  <div class="series-plot">
    <div class="plot-metrics">
      <div v-for="(metric, index) in metrics" :key="index" class="plot-reading">
        <div class="plot-reading-value">
          <span class="plot-reading-label">{{ metric.label }}</span>
          <strong>{{ metric.point?.value == null ? '—' : numbers.format(metric.point.value) }} {{ metric.point?.unit }}</strong>
        </div>
        <span class="plot-reading-time">{{ metric.time === undefined ? '—' : formatTime(metric.time) }}</span>
      </div>
    </div>
    <div class="plot-area">
      <canvas ref="canvas" :aria-label="label" role="img" tabindex="0"
        @pointerdown="begin" @pointermove="updateHover" @pointerup="finish"
        @pointerleave="leave" @pointercancel="cancelDrag" @keydown.esc="clearSelection"
        @keydown.left.prevent="pinBy(-1)" @keydown.right.prevent="pinBy(1)" />
      <div v-if="highlight" class="plot-range">
        <span>{{ formatTime(highlight.start) }} —</span>
        <span>{{ formatTime(highlight.end) }}</span>
      </div>
    </div>
    <p v-if="!selectedExtrema.length">{{ t('plot.empty') }}</p>
  </div>
</template>
