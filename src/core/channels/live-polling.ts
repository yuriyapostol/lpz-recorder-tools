export const liveIntervalSeconds = 1

export function createLivePolling(
  read: (signal: AbortSignal) => Promise<boolean>,
  isVisible: () => boolean,
) {
  const interval = liveIntervalSeconds * 1000
  const firstRetry = 20_000
  const maxDelay = 60_000
  let enabled = false
  let delay = interval
  let dueAt = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let request: AbortController | undefined

  function clearTimer() {
    clearTimeout(timer)
    timer = undefined
  }

  function schedule() {
    if (!enabled || !isVisible() || request || timer !== undefined) return

    const wait = dueAt - Date.now()
    if (wait <= 0) void run()
    else timer = setTimeout(() => {
      timer = undefined
      schedule()
    }, wait)
  }

  async function run() {
    const controller = new AbortController()
    request = controller
    let success = false
    try {
      success = await read(controller.signal)
    } catch {
      // Treat a rejected read like any other failed attempt.
    } finally {
      if (!controller.signal.aborted) {
        delay = success ? interval : Math.min(Math.max(firstRetry, delay * 2), maxDelay)
        dueAt = Date.now() + delay
      }
      request = undefined
      schedule()
    }
  }

  return {
    start() {
      if (enabled) return
      enabled = true
      delay = interval
      dueAt = Date.now()
      schedule()
    },
    stop() {
      enabled = false
      clearTimer()
      request?.abort()
    },
    visibilityChanged() {
      if (!isVisible()) {
        clearTimer()
        if (request) dueAt = Date.now() + delay
        request?.abort()
      } else {
        schedule()
      }
    },
  }
}
