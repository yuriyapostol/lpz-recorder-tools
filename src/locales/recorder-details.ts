import type { LprRecorderMetadata } from '../parsers/lpr'
import { formatRecorderDate } from './date-format'

export function recorderDetailFields(metadata: LprRecorderMetadata | undefined, title: string | undefined, locale: string) {
  const { deviceName, deviceType, serialNumber, manufacturedOn, firmwareVersion } = metadata ?? {}
  return [
    { label: 'monitoring.deviceName', value: deviceName === title ? undefined : deviceName },
    { label: 'monitoring.deviceType', value: deviceType },
    { label: 'monitoring.serialNumber', value: serialNumber },
    { label: 'monitoring.manufacturedOn', value: manufacturedOn && formatRecorderDate(manufacturedOn, locale) },
    { label: 'monitoring.firmware', value: firmwareVersion },
  ].filter(detail => detail.value)
}
