export function csvText(value: string): string {
  const safe = /^[\s\u0000-\u001f]*[=+\-@\t\r\n]/.test(value) ? "'" + value : value
  return '"' + safe.replaceAll('"', '""') + '"'
}
