import { RecorderError } from '../recorder-error.ts'

export function createFetchResponse(
  fetcher: typeof fetch = globalThis.fetch.bind(globalThis),
  timeoutMs: number | null = 15_000,
) {
  return async <T>(url: URL, read: (response: Response) => Promise<T>, signal?: AbortSignal): Promise<T> => {
    const controller = new AbortController()
    const requestSignal = controller.signal
    let timedOut = false
    const cancel = () => controller.abort(signal?.reason)
    if (signal?.aborted) cancel()
    else signal?.addEventListener('abort', cancel, { once: true })
    const timeout = timeoutMs === null ? undefined : setTimeout(() => {
      if (requestSignal.aborted) return
      timedOut = true
      controller.abort(new DOMException('Request timed out', 'TimeoutError'))
    }, timeoutMs)

    try {
      const response = await fetcher(url, {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: requestSignal,
      })
      if (!response.ok) throw new RecorderError('http', response.status)
      return await read(response)
    } catch (error) {
      if (error instanceof RecorderError) throw error
      if (requestSignal?.aborted) {
        throw new RecorderError(timedOut ? 'timeout' : 'aborted')
      }
      if (error instanceof SyntaxError) throw new RecorderError('invalidResponse')
      throw new RecorderError('network')
    } finally {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', cancel)
    }
  }
}
