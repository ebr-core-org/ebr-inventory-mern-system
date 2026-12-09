// A report period picked with DateRangeFields: { mode: 'day' | 'range', from, to } ("YYYY-MM-DD").
export interface DateRange {
  mode: 'day' | 'range'
  from: string
  to: string
}

// "YYYY-MM-DD" strings compare in date order.
export const isBackwards = (from: string | undefined, to: string | undefined): boolean => Boolean(from && to && from > to)

// True when the period can be generated.
export function isValidRange({ mode, from, to }: DateRange): boolean {
  return mode === 'range' ? Boolean(from && to) && !isBackwards(from, to) : Boolean(from)
}

// The { from, to } to request; a single day is from === to.
export function rangePeriod({ mode, from, to }: DateRange): { from: string; to: string } {
  return { from, to: mode === 'range' ? to : from }
}
