import { RecorderError } from '../recorder-error.ts'

export function createFetchResponse(
  fetcher: typeof fetch = globalThis.fetch.bind(globalThis),
  timeoutMs: number | null = 15_000,
) {
  return async <T>(url: URL, read: (response: Response) => Promise<T>, signal?: AbortSignal): Promise<T> => {
    const timeout = timeoutMs === null ? undefined : AbortSignal.timeout(timeoutMs)
    const requestSignal = signal && timeout ? AbortSignal.any([signal, timeout]) : signal ?? timeout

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
        throw new RecorderError(timeout?.aborted && requestSignal.reason === timeout.reason ? 'timeout' : 'aborted')
      }
      if (error instanceof SyntaxError) throw new RecorderError('invalidResponse')
      throw new RecorderError('network')
    }
  }
}
