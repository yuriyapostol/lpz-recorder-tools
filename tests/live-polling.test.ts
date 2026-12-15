import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLivePolling } from '../src/core/channels/live-polling'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('automatic live readings', () => {
  it('starts on demand and waits ten seconds after the request completes', async () => {
    let finish!: (success: boolean) => void
    const read = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve }))
    const polling = createLivePolling(read, () => true)

    await vi.advanceTimersByTimeAsync(20_000)
    expect(read).not.toHaveBeenCalled()
    polling.start()
    expect(read).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(25_000)
    expect(read).toHaveBeenCalledTimes(1)
    finish(true)
    await vi.advanceTimersByTimeAsync(9_999)
    expect(read).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(read).toHaveBeenCalledTimes(2)
    polling.stop()
    finish(false)
  })

  it('backs off after errors and goes back to ten seconds after a success', async () => {
    const read = vi.fn<() => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValue(true)
    const polling = createLivePolling(read, () => true)

    polling.start()
    for (const [pause, count] of [[20_000, 2], [40_000, 3], [60_000, 4], [10_000, 5]]) {
      await vi.advanceTimersByTimeAsync(pause - 1)
      expect(read).toHaveBeenCalledTimes(count - 1)
      await vi.advanceTimersByTimeAsync(1)
      expect(read).toHaveBeenCalledTimes(count)
    }
    polling.stop()
  })

  it('aborts in-flight work on pause and does not overlap a quick restart', async () => {
    let finish!: (success: boolean) => void
    const read = vi.fn((_signal: AbortSignal) =>
      new Promise<boolean>((resolve) => { finish = resolve }),
    )
    const polling = createLivePolling(read, () => true)

    polling.start()
    polling.stop()
    expect(read.mock.calls[0][0].aborted).toBe(true)
    polling.start()
    expect(read).toHaveBeenCalledTimes(1)
    finish(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(read).toHaveBeenCalledTimes(2)
    polling.stop()
    finish(false)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('does not read while the tab is hidden and resumes only if enabled', async () => {
    let visible = true
    const read = vi.fn(async () => true)
    const polling = createLivePolling(read, () => visible)

    polling.start()
    await vi.advanceTimersByTimeAsync(1_000)
    visible = false
    polling.visibilityChanged()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(read).toHaveBeenCalledTimes(1)
    visible = true
    polling.visibilityChanged()
    expect(read).toHaveBeenCalledTimes(2)
    polling.stop()
    polling.visibilityChanged()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(read).toHaveBeenCalledTimes(2)
  })
})
