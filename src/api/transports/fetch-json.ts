import { createFetchResponse } from './fetch-response'

export type ReadJson = (url: URL, signal?: AbortSignal) => Promise<unknown>

export function createFetchJson(
  fetcher: typeof fetch = globalThis.fetch.bind(globalThis),
  timeoutMs = 15_000,
): ReadJson {
  const fetchResponse = createFetchResponse(fetcher, timeoutMs)
  // The recorder uses application/jsonrequest for this JSON response.
  return (url, signal) => fetchResponse(url, (response) => response.json(), signal)
}
