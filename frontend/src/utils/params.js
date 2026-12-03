// The list pages keep their search and filters in the URL. Returns a copy of `prev` with `changes`
// applied: lists become repeated keys (?brand=A&brand=B), and empty values remove the key.
export function applyParamChanges(prev, changes) {
  const next = new URLSearchParams(prev)
  for (const [key, value] of Object.entries(changes)) {
    next.delete(key)
    for (const v of [].concat(value || [])) if (v) next.append(key, v)
  }
  return next
}
