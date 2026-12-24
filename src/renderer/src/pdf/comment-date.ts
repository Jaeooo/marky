/** A date in a PDF, D:20261103101500+09'00', of which all after the day may be missing. */
const DATE = /^(?:D:)?(\d{4})(\d\d)(\d\d)(?:(\d\d)(\d\d)?(\d\d)?)?(?:(Z)|([+-])(\d\d)'?(\d\d)?)?/

/** It in the reader's language and time zone; empty for what is no date. */
export function commentDate(text: string | null, language: string): string {
  const match = DATE.exec(text ?? '')
  if (!match) return ''
  const [year, month, day, hour, minute, second] = match
    .slice(1, 7)
    .map((part) => Number(part ?? 0))
  const [zulu, sign, zoneHours, zoneMinutes] = match.slice(7)
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return ''
  const hasTime = match[4] !== undefined
  // Without a zone it is the time on the writer's clock. A day alone is the same day everywhere.
  const zoned = hasTime && (zulu || sign)
  const offset = (sign === '-' ? -1 : 1) * (Number(zoneHours ?? 0) * 60 + Number(zoneMinutes ?? 0))
  const date = zoned
    ? new Date(Date.UTC(year, month - 1, day, hour, minute - offset, second))
    : new Date(year, month - 1, day, hour, minute, second)
  return new Intl.DateTimeFormat(language, {
    dateStyle: 'medium',
    timeStyle: hasTime ? 'short' : undefined
  }).format(date)
}
