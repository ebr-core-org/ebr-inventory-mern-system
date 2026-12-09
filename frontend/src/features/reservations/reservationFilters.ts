// The Reservations page filter (see ReservationFilter.jsx), kept in the URL as ?due=.
import type { DueFilter, ReservationList } from '../../api/types'

export interface ReservationFilters {
  due: DueFilter
}

export const EMPTY_RESERVATION_FILTERS: ReservationFilters = { due: '' }

// value: the URL param; count: the key in the page's counts.
export const DUE_OPTIONS: { value: DueFilter; label: string; count: keyof ReservationList['counts'] }[] = [
  { value: '', label: 'All', count: 'all' },
  { value: 'overdue', label: 'Overdue', count: 'overdue' },
  { value: 'today', label: 'Due today', count: 'today' },
  { value: 'upcoming', label: 'Upcoming', count: 'upcoming' },
]

export const countReservationFilters = (filters: ReservationFilters): number => (filters.due ? 1 : 0)

// One removable chip per active filter, for ActiveFilters.
export function reservationChips(filters: ReservationFilters): { id: string; label: string; without: ReservationFilters }[] {
  const due = DUE_OPTIONS.find((o) => o.value && o.value === filters.due)
  return due ? [{ id: 'due', label: `Due: ${due.label}`, without: { ...filters, due: '' } }] : []
}
