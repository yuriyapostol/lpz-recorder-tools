import type { LprRecorderMetadata } from '../../parsers/lpr'
import { localDateTime, localUtcOffset } from './local-period'

export function receivedArchiveName(startedAt: number, recorder?: LprRecorderMetadata) {
  const clean = (value?: string) => value?.replace(/[^\p{L}\p{N}-]+/gu, '-').replace(/^-+|-+$/g, '')
  const identity = [clean(recorder?.deviceType), clean(recorder?.serialNumber)].filter(Boolean).join('_')
  const timestamp = localDateTime(startedAt).replace('T', '_').replaceAll(':', '-')
  return `${identity || 'archive'}_request_${timestamp}${localUtcOffset(startedAt).replace(':', '')}.lpr`
}

export function archiveRequestTimeFromName(name: string) {
  const match = /_request_(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})([+-]\d{2})(\d{2})(?: \(\d+\))?\.lpr$/i.exec(name)
  if (!match) return
  const [, date, hour, minute, second, offsetHour, offsetMinute] = match
  const iso = `${date}T${hour}:${minute}:${second}${offsetHour}:${offsetMinute}`
  if (Number.isFinite(Date.parse(iso))) return iso.replace('T', ' ')
}
