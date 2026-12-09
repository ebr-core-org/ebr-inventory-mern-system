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
