export const dateFields = { year: 'numeric', month: '2-digit', day: '2-digit' } as const

export function formatRecorderDate(value: string, locale: string) {
  const fields = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value)
  if (!fields) return value
  const [, day, month, year] = fields
  const date = new Date(`${year}-${month}-${day}T00:00:00Z`)
  if (date.getUTCDate() !== Number(day)) return value
  return date.toLocaleDateString(locale, { ...dateFields, timeZone: 'UTC' })
}
