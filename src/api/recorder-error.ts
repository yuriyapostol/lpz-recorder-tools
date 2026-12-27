export type RecorderErrorCode =
  | 'invalidAddress'
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'http'
  | 'invalidResponse'
  | 'invalidPeriod'
  | 'archiveClock'
  | 'archiveTooLarge'
  | 'archiveWrite'

export class RecorderError extends Error {
  constructor(
    readonly code: RecorderErrorCode,
    readonly status?: number,
  ) {
    super(code)
    this.name = 'RecorderError'
  }
}
