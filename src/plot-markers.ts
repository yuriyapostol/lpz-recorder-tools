import { inject, provide, reactive, type InjectionKey } from 'vue'
import type { TimeRange } from './core/channels/plot'

interface PlotMarkers {
  selection?: TimeRange
  preview?: TimeRange
  fixed?: number
  hover?: number
}

const markerKey: InjectionKey<PlotMarkers> = Symbol('plotMarkers')

export function providePlotMarkers() {
  const markers = reactive<PlotMarkers>({})
  provide(markerKey, markers)
  return markers
}

export function usePlotMarkers() {
  const markers = inject(markerKey)
  if (!markers) throw new Error('Missing plot marker group')
  return markers
}

export function resetMarkers(markers: PlotMarkers) {
  markers.fixed = markers.hover = markers.preview = markers.selection = undefined
}
