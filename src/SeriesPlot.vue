<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { resetMarkers, usePlotMarkers } from './plot-markers'
import { orderedRange, plotExtrema, plotGridValues, plotScale, reduceLivePoints,
  type PlotPoint, type PlotPoints, type PlotScale } from './core/channels/plot'
import { layoutMarkerLabels, markerHalfWidth } from './core/channels/plot-marker-labels'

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
const plotInsets = { left: 52, right: 16, top: 35, bottom: 28 }
const timeLabelOffset = 15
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
  const time = markers.selection ? endTime.value : markers.fixed ?? endTime.value
  if (time !== undefined) return markerAt(time)
})
const hover = computed(() => {
  if (markers.hover !== undefined) return markerAt(markers.hover)
})
const reading = computed(() => hover.value ?? fixed.value)
const selectedExtrema = computed(() => markers.selection ? plotExtrema(props.points, markers.selection) : extrema.value)
const highlight = computed(() => markers.preview ?? markers.selection)
const selectionGroups = computed(() => markers.selection
  ? (selectedExtrema.value.length ? selectedExtrema.value : [undefined]) : [])
const metrics = computed(() => {
  const point = reading.value?.point
  return [
    ...(point?.value == null ? [] : [{ kind: undefined, label: undefined, point }]),
    ...selectionGroups.value.flatMap(group => [
      { kind: 'minimum', label: t('plot.minimum'), point: group?.minimum },
      { kind: 'maximum', label: t('plot.maximum'), point: group?.maximum },
    ]),
  ]
})

type MarkerKind = 'hover' | 'fixed' | 'minimum' | 'maximum'
const timeMarkers = computed(() => {
  const result: { time: number; kind: MarkerKind }[] = []
  const reference = fixed.value
  const pinned = reference && !markers.selection && markers.fixed !== undefined &&
    reference.time !== startTime.value && reference.time !== endTime.value ? reference : undefined
  const pointer = hover.value ?? (pinned ? undefined : reference)
  if (pointer) result.push({ time: pointer.time, kind: 'hover' })
  if (markers.selection) {
    for (const group of selectedExtrema.value) {
      result.push({ time: group.minimum.time, kind: 'minimum' }, { time: group.maximum.time, kind: 'maximum' })
    }
  } else if (pinned) {
    result.push({ time: pinned.time, kind: 'fixed' })
  }
  return result
})
const numbers = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 6 }))
const gridNumbers = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 15 }))
const dateFields = { year: 'numeric', month: '2-digit', day: '2-digit' } as const
const timeFields = { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' } as const
const dateFormats = computed(() => {
  // LPR stores wall-clock fields. Display those fields without shifting to the browser's zone.
  const timeZone = props.recorderClock ? 'UTC' : undefined
  return {
    date: new Intl.DateTimeFormat(locale.value, { ...dateFields, timeZone }),
    time: new Intl.DateTimeFormat(locale.value, { ...timeFields, timeZone }),
    full: new Intl.DateTimeFormat(locale.value, { ...dateFields, ...timeFields, timeZone }),
  }
})
function formatTime(time: number, format: keyof typeof dateFormats.value = 'full') {
  const date = new Date(Math.round(time / 1000) * 1000)
  return Number.isFinite(date.getTime()) ? dateFormats.value[format].format(date) : '—'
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
  const ink = '#000'
  const paper = style.backgroundColor
  const line = '#c8c8c8'
  const markerColors = {
    hover: ink, fixed: ink,
    minimum: '#187642', maximum: '#b82736',
  }
  const { left, top } = plotInsets
  const right = width - plotInsets.right, bottom = height - plotInsets.bottom
  const start = startTime.value, end = endTime.value
  if (start === undefined || end === undefined) return
  const duration = Math.max(1, end - start)
  const x = (time: number) => left + (time - start) / duration * (right - left)

  context.font = style.getPropertyValue('--plot-label-font').trim()
  context.textBaseline = 'middle'
  const drawTimeBounds = () => {
    if (highlight.value) return
    context.fillStyle = ink
    const labelWidth = (right - left - 10) / 2
    context.textAlign = 'left'
    context.fillText(formatTime(start), left, bottom + timeLabelOffset, labelWidth)
    context.textAlign = 'right'
    context.fillText(formatTime(end), right, bottom + timeLabelOffset, labelWidth)
  }
  context.textAlign = 'right'
  context.fillStyle = ink

  if (highlight.value && highlight.value.end > start && highlight.value.start < end) {
    const leftEdge = x(Math.max(start, highlight.value.start))
    const rightEdge = x(Math.min(end, highlight.value.end))
    context.save()
    context.fillStyle = '#ffdf00'
    context.globalAlpha = .34
    context.fillRect(leftEdge, top, rightEdge - leftEdge, bottom - top)
    context.globalAlpha = .8
    context.fillRect(leftEdge, top, 1, bottom - top)
    context.fillRect(rightEdge, top, 1, bottom - top)
    context.restore()
  }

  const range = valueScale.value
  if (!range) {
    drawTimeBounds()
    drawMarkers(context, markerColors, paper, x, { left, right, top, bottom, start, end })
    return
  }
  const { minimum, maximum } = range
  const y = (value: number) => bottom - (value - minimum) / (maximum - minimum) * (bottom - top)
  context.strokeStyle = line
  for (const value of plotGridValues(range)) {
    context.beginPath()
    context.moveTo(left, y(value))
    context.lineTo(right, y(value))
    context.stroke()
    context.fillText(gridNumbers.value.format(value), left - 6, y(value), left - 10)
  }
  context.save()
  context.beginPath()
  context.rect(left, 0, right - left, height)
  context.clip()
  context.strokeStyle = '#005ac7'
  context.fillStyle = '#005ac7'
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
  context.restore()
  drawTimeBounds()
  drawMarkers(context, markerColors, paper, x, { left, right, top, bottom, start, end })
}

function drawMarkers(
  context: CanvasRenderingContext2D, colors: Record<MarkerKind, string>, paper: string, x: (time: number) => number,
  bounds: { left: number; right: number; top: number; bottom: number; start: number; end: number },
) {
  const { top, bottom, start, end } = bounds
  const markerTip = top - 6
  const showDate = formatTime(start, 'date') !== formatTime(end, 'date')
  const active = timeMarkers.value.filter(({ time }) => time >= start && time <= end).map(marker => {
    const opposite = marker.kind === 'minimum' ? 'maximum' : marker.kind === 'maximum' ? 'minimum' : undefined
    const shared = opposite && timeMarkers.value.some(other => other.time === marker.time && other.kind === opposite)
    const direction = shared ? (marker.kind === 'minimum' ? -1 : 1) : 0
    const anchor = x(marker.time) + direction
    const center = anchor + direction * markerHalfWidth
    const time = formatTime(marker.time, 'time')
    const lines = showDate ? [formatTime(marker.time, 'date'), time] : [time]
    return { ...marker, anchor, center, lines, width: Math.ceil(Math.max(...lines.map(text => context.measureText(text).width))) }
  })
  const labels = layoutMarkerLabels(active, bounds)
  const hoverLines = active.find(marker => marker.kind === 'hover')?.lines
  context.save()
  context.textAlign = 'left'
  // Paint the hover marker last so its contour remains visible on top of other markers.
  for (let index = active.length - 1; index >= 0; index--) {
    const { anchor, center, kind, lines } = active[index]
    const dashed = kind === 'hover'
    context.strokeStyle = colors[kind]
    context.lineWidth = dashed ? 1 : 1.5
    context.setLineDash(dashed ? [5, 4] : [])
    context.beginPath()
    context.moveTo(anchor, markerTip)
    context.lineTo(anchor, bottom)
    context.stroke()

    context.setLineDash([])
    context.beginPath()
    context.moveTo(center - markerHalfWidth, markerTip - 14)
    context.lineTo(center + markerHalfWidth, markerTip - 14)
    context.lineTo(center + markerHalfWidth, markerTip - 5)
    context.lineTo(anchor, markerTip)
    context.lineTo(center - markerHalfWidth, markerTip - 5)
    context.closePath()
    context.fillStyle = dashed ? paper : colors[kind]
    context.fill()
    if (dashed) context.stroke()

    const label = labels[index]
    const duplicatesHover = kind === 'fixed' && lines.every((text, line) => text === hoverLines?.[line])
    if (label && !duplicatesHover) {
      const lineHeight = 13
      const firstLine = top - timeLabelOffset - (lines.length - 1) * lineHeight
      context.fillStyle = paper
      context.fillRect(label.left - 2, firstLine - lineHeight / 2, label.right - label.left + 4, lines.length * lineHeight)
      context.fillStyle = '#000'
      lines.forEach((text, line) => context.fillText(text, label.left, firstLine + line * lineHeight))
    }
  }
  context.restore()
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
    ? time >= point.end && (time !== endTime.value || time !== point.end)
    : !!point && !!next?.breakBefore && time > point.time
  return { time, index: low, point: inGap ? undefined : point }
}

function position(event: MouseEvent, includeRightGutter = false) {
  const rect = canvas.value?.getBoundingClientRect()
  if (!rect) return
  const x = event.clientX - rect.left, y = event.clientY - rect.top
  const { left, right, top, bottom } = plotInsets
  const rightEdge = rect.width - right
  if (x < left || (!includeRightGutter && x > rightEdge) || y < top || y > rect.height - bottom) return
  if (rightEdge - x <= 3) return 1
  return (x - left) / (rightEdge - left)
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
  const fraction = position(event, true)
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
  const fraction = position(event, true)
  if (fraction === undefined || startTime.value === undefined || endTime.value === undefined) return
  if (fraction === 1) {
    markers.fixed = undefined
    return
  }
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
watch([drawnPoints, valueScale, startTime, dateFormats, timeMarkers, highlight, canvas], draw, { flush: 'post' })
</script>

<template>
  <div class="series-plot">
    <div v-if="metrics.length" class="plot-metrics">
      <div v-for="(metric, index) in metrics" :key="index" class="plot-reading"
        :class="metric.kind && 'plot-reading-' + metric.kind">
        <div class="plot-reading-value">
          <span v-if="metric.label" class="plot-reading-label">{{ metric.label }}</span>
          <span class="plot-reading-measurement">
            <strong>{{ metric.point?.value == null ? '—' : numbers.format(metric.point.value) }}</strong>
            <span v-if="metric.point?.unit" class="plot-reading-unit">{{ metric.point.unit }}</span>
          </span>
        </div>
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
