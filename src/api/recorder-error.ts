export type RecorderErrorCode =
  | 'invalidAddress'
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'http'
  | 'invalidResponse'

export class RecorderError extends Error {
  constructor(
    readonly code: RecorderErrorCode,
    readonly status?: number,
  ) {
    super(code)
    this.name = 'RecorderError'
  }
}
