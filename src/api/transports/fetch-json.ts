import { RecorderError } from '../recorder-error'

export type ReadJson = (url: URL, signal?: AbortSignal) => Promise<unknown>

export function createFetchJson(
  fetcher: typeof fetch = globalThis.fetch.bind(globalThis),
  timeoutMs = 15_000,
): ReadJson {
  return async (url, signal) => {
    const timeout = AbortSignal.timeout(timeoutMs)
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout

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
      if (!response.ok) {
        throw new RecorderError('http', response.status)
      }

      // The recorder uses application/jsonrequest for this JSON response.
      return await response.json()
    } catch (error) {
      if (error instanceof RecorderError) throw error
      if (requestSignal.aborted) {
        throw new RecorderError(requestSignal.reason === timeout.reason ? 'timeout' : 'aborted')
      }
      if (error instanceof SyntaxError) throw new RecorderError('invalidResponse')
      throw new RecorderError('network')
    }
  }
}
