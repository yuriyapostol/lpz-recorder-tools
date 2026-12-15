import { RecorderError } from './recorder-error'

export function parseRecorderOrigin(input: string): URL {
  const address = input.trim()
  if (!address || /[\s\\]/.test(address)) {
    throw new RecorderError('invalidAddress')
  }

  const url = URL.parse(address.includes('://') ? address : `http://${address}`)
  if (
    !url ||
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.href !== `${url.origin}/`
  ) {
    throw new RecorderError('invalidAddress')
  }

  return url
}
