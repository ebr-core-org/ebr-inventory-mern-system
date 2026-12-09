// Dates are calendar days stored as UTC midnight, so format them in UTC.
const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: '2-digit',
  day: '2-digit',
  year: 'numeric',
  timeZone: 'UTC',
})
const numberFormat = new Intl.NumberFormat('en-US')

// "2026-10-16T00:00:00.000Z" → "10/16/2026"
export function formatDate(value: string | number | Date | null | undefined): string {
  return value ? dateFormat.format(new Date(value)) : '—'
}

export function formatNumber(value: number | null | undefined): string {
  return numberFormat.format(value ?? 0)
}

// Today in the user's time zone as "YYYY-MM-DD", the value an <input type="date"> uses.
export function todayInputValue(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function pluralize(count: number, word: string): string {
  return `${formatNumber(count)} ${word}${count === 1 ? '' : 's'}`
}
