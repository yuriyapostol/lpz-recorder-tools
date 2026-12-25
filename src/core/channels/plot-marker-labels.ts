export const markerHalfWidth = 4.5
const labelGap = 8

interface Interval {
  left: number
  right: number
}

interface MarkerLabel {
  center: number
  width: number
}

function markerSlot({ center }: MarkerLabel): Interval {
  return { left: center - markerHalfWidth, right: center + markerHalfWidth }
}

function adjacentLabel({ center, width }: MarkerLabel, bounds: Interval, occupied: readonly Interval[]) {
  const leftEdge = center - markerHalfWidth - labelGap
  const rightEdge = center + markerHalfWidth + labelGap
  const candidates = [{ left: rightEdge, right: rightEdge + width }, { left: leftEdge - width, right: leftEdge }]
  return candidates.find(({ left, right }) => left >= bounds.left && right <= bounds.right &&
    occupied.every(other => right + labelGap <= other.left || left >= other.right + labelGap))
}

export function layoutMarkerLabels(
  markers: readonly MarkerLabel[], bounds: Interval,
): (Interval | undefined)[] {
  const occupied = markers.map(markerSlot)
  return markers.map(marker => {
    const label = adjacentLabel(marker, bounds, occupied)
    if (label) occupied.push(label)
    return label
  })
}

export function layoutPointerLabel(
  pointer: MarkerLabel, bounds: Interval, markers: readonly MarkerLabel[], labels: readonly (Interval | undefined)[],
) {
  const occupied = [...markers.map(markerSlot), ...labels.filter(label => label !== undefined)]
  const available = Math.max(pointer.center - bounds.left, bounds.right - pointer.center) - markerHalfWidth - labelGap
  return adjacentLabel({ ...pointer, width: Math.min(pointer.width, available) }, bounds, occupied)
}

export function centeredPlotLabel(center: number, width: number, bounds: Interval): Interval {
  const fittedWidth = Math.min(width, bounds.right - bounds.left)
  const left = Math.max(bounds.left, Math.min(center - fittedWidth / 2, bounds.right - fittedWidth))
  return { left, right: left + fittedWidth }
}

interface TimeLabel {
  time: number
  date: string
  timeText: string
  dateTimeText: string
}

interface TimeTick extends TimeLabel {
  center: number
}

interface TimeSelection {
  start: TimeLabel
  end: TimeLabel
  center: number
}

function datedLabels(labels: readonly TimeLabel[]) {
  const ordered = [...labels].sort((a, b) => a.time - b.time)
  const dated = new Set<TimeLabel>()
  for (let index = 1; index < ordered.length; index++) {
    const before = ordered[index - 1], after = ordered[index]
    if (before.date !== after.date) {
      dated.add(before)
      dated.add(after)
    }
  }
  const first = ordered[0]
  if (first && ![...dated].some(label => label.date === first.date)) dated.add(first)
  return dated
}

function overlaps(a: Interval, b: Interval) {
  const gap = 6
  return a.left < b.right + gap && b.left < a.right + gap
}

export function layoutPlotTimeLabels(
  ticks: readonly TimeTick[], bounds: Interval, measure: (text: string) => number, selection?: TimeSelection,
) {
  const place = (visible: readonly TimeTick[]) => {
    const dated = datedLabels(selection ? [...visible, selection.start, selection.end] : visible)
    const textFor = (label: TimeLabel) => dated.has(label) ? label.dateTimeText : label.timeText
    const position = (text: string, center: number) =>
      ({ text, ...centeredPlotLabel(center, measure(text), bounds) })
    return {
      ticks: visible.map(tick => position(textFor(tick), tick.center)),
      selection: selection && position(`${textFor(selection.start)} — ${textFor(selection.end)}`, selection.center),
      dates: new Set(Array.from(dated, label => label.date)),
    }
  }
  const blockedTick = (layout: ReturnType<typeof place>) => {
    const selectionLabel = layout.selection
    const covered = selectionLabel ? layout.ticks.findIndex(tick => overlaps(tick, selectionLabel)) : -1
    if (covered >= 0) return covered
    return layout.ticks.findIndex((tick, index) => index > 0 && overlaps(tick, layout.ticks[index - 1]))
  }

  let visible = [...ticks]
  const hidden: TimeTick[] = []
  let layout = place(visible)
  for (let index = blockedTick(layout); index >= 0; index = blockedTick(layout)) {
    hidden.push(...visible.splice(index, 1))
    layout = place(visible)
  }
  // Hiding a tick can shorten the date labels nearby and make room for another tick.
  for (const tick of hidden) {
    const candidate = [...visible, tick].sort((a, b) => a.time - b.time)
    const candidateLayout = place(candidate)
    if (blockedTick(candidateLayout) < 0) {
      visible = candidate
      layout = candidateLayout
    }
  }
  return layout
}
