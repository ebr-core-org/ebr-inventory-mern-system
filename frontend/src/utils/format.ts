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

// A time today, in the user's time zone: "3:42 PM".
const timeFormat = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })
export function formatTime(value: string | number | Date): string {
  return timeFormat.format(new Date(value))
}

// An entry's calendar day with the time it was saved: "12/28/2026 · 3:42 PM". The time is the
// saved time even when the entry is back-dated. Only the date when the time isn't known.
export function formatDateWithTime(date: string | null | undefined, savedAt: string | null | undefined): string {
  return date && savedAt ? `${formatDate(date)} · ${formatTime(savedAt)}` : formatDate(date)
}

// Whether an account is locked out by wrong passwords now (User.lockedUntil).
export const isLockedNow = (lockedUntil: string | null | undefined): boolean =>
  Boolean(lockedUntil && new Date(lockedUntil).getTime() > Date.now())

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
