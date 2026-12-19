// The list pages keep their search and filters in the URL. Returns a copy of `prev` with `changes`
// applied: lists become repeated keys (?brand=A&brand=B), and empty values remove the key.
export function applyParamChanges(
  prev: URLSearchParams | string,
  changes: Record<string, string | string[] | null | undefined>,
): URLSearchParams {
  const next = new URLSearchParams(prev)
  for (const [key, value] of Object.entries(changes)) {
    next.delete(key)
    for (const v of ([] as string[]).concat(value || [])) if (v) next.append(key, v)
  }
  return next
}

// A calendar day from the URL ("2026-11-20"), or null when it's missing or not a real day, as in a
// mistyped link. Formatting such a date would crash the page.
export function readDay(searchParams: URLSearchParams, key: string): string | null {
  const value = searchParams.get(key) ?? ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00Z`)
  // February 31 becomes March 3, so compare it with what was asked for.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : null
}
