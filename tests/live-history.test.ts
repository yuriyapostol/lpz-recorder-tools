import { describe, expect, it } from 'vitest'
import { createLiveHistory } from '../src/core/channels/live-history'
import { reduceLivePoints } from '../src/core/channels/plot'

const channel = { number: '1', name: 'Temperature', unit: '°C', value: '12,5' }

describe('live history', () => {
  it('retains both endpoints of a full day through rollover and period changes', () => {
    const history = createLiveHistory()
    for (let second = 0; second <= 86402; second++) history.append(second * 1000, [channel], false)
    const { length, options, points } = history.view()
    expect(length).toBe(86401)
    for (const seconds of [86400, 18000, 3600, 900, 300, 120, 90, 60, 7, 1]) {
      const window = points(options[0], seconds)
      expect(window.length).toBe(seconds + 1)
      expect(window[0].time).toBe(86402000 - seconds * 1000)
      expect(window.at(-1)?.time).toBe(86402000)
    }
    expect(points(options[0])).toHaveLength(86401)
  })

  it('uses elapsed time across gaps and keeps missing readings empty', () => {
    const history = createLiveHistory()
    history.append(0, [channel], true)
    history.append(300000, [channel], true)
    history.append(301000, [], false)
    const { options, points } = history.view()
    expect(points(options[0], 300)).toMatchObject([
      { time: 300000, value: 12.5, breakBefore: true },
      { time: 301000, value: null },
    ])
    expect(points(options[0], 900)).toHaveLength(3)
  })

  it('removes channels after their last numeric reading expires', () => {
    const history = createLiveHistory()
    history.append(0, [channel], true)
    for (let i = 1; i <= 86401; i++) history.append(i * 1000, [], false)
    expect(history.view().options).toEqual([])
  })

  it('keeps peaks, endpoints, missing values and breaks when reducing dense readings', () => {
    const points = [0, 1, 8, 2, -5, 0, 1, 2, null, 3].map((value, time) => ({
      time, value, breakBefore: time === 6,
    }))
    expect(reduceLivePoints(points, 1).map(p => p.time)).toEqual([0, 2, 4, 5, 6, 7, 8, 9])
  })
})
