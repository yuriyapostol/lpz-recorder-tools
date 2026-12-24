export const markerHalfWidth = 4.5
const labelGap = 8

interface Interval {
  left: number
  right: number
}

export function layoutMarkerLabels(
  markers: readonly { center: number; width: number }[], bounds: Interval,
): (Interval | undefined)[] {
  const occupied = markers.map(({ center }) => ({ left: center - markerHalfWidth, right: center + markerHalfWidth }))
  return markers.map(({ center, width }, index) => {
    const leftEdge = center - markerHalfWidth - labelGap
    const rightEdge = center + markerHalfWidth + labelGap
    const right = findLabel(rightEdge, bounds.right, width, occupied, index === 0)
    const left = findLabel(-leftEdge, -bounds.left, width,
      occupied.map(interval => ({ left: -interval.right, right: -interval.left })), index === 0)
    if (right === undefined && left === undefined) return
    const slot = right !== undefined && (left === undefined || right - rightEdge <= left + leftEdge)
      ? { left: right, right: right + width }
      : { left: -left! - width, right: -left! }
    occupied.push(slot)
    return slot
  })
}

function findLabel(
  start: number, limit: number, width: number, occupied: readonly Interval[], priority: boolean,
): number | undefined {
  let edge = start
  for (const interval of [...occupied].sort((a, b) => a.left - b.left)) {
    if (interval.right + labelGap <= edge) continue
    if (interval.left - labelGap >= edge + width) break
    if (!priority) return
    edge = interval.right + labelGap
  }
  if (edge + width <= limit) return edge
}
