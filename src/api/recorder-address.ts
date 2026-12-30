import { RecorderError } from './recorder-error'

export function parseRecorderAddress(input: string): URL {
  const address = input.trim()
  if (!address || /[\s\\]/.test(address)) {
    throw new RecorderError('invalidAddress')
  }

  let url: URL
  try {
    url = new URL(address.includes('://') ? address : `http://${address}`)
  } catch {
    throw new RecorderError('invalidAddress')
  }
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.href !== `${url.origin}${url.pathname}`
  ) {
    throw new RecorderError('invalidAddress')
  }

  if (!url.pathname.endsWith('/')) url.pathname += '/'
  return url
}

export function recorderAddress(url: URL): string {
  return url.pathname === '/' ? url.origin : url.href
}
