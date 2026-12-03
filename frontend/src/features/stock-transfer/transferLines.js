// The rules of the Stock Transfer panel's lines (StockTransferPanel.jsx), kept apart from the
// component so they can be tested on their own. Each line is an OUT on the From item and an IN on
// the To item (backend transfers.controller.js); quantities are kept as the typed text.

let nextLineKey = 1
// inTouched: Qty in was typed by hand; until then it copies Qty out.
export const emptyLine = () => ({
  key: nextLineKey++,
  outQty: '',
  inQty: '',
  inTouched: false,
  fromText: '',
  fromItem: null,
  toText: '',
  toItem: null,
})

export const isQty = (text) => text.trim() !== '' && Number.isInteger(Number(text)) && Number(text) >= 1

// The changes to a line when Qty out is typed: Qty in copies it until Qty in was typed.
export function outQtyChange(line, text) {
  return line.inTouched ? { outQty: text } : { outQty: text, inQty: text }
}

// The changes to a line when Qty in is typed. Clearing it makes it follow Qty out again.
export function inQtyChange(line, text) {
  return text.trim() === '' ? { inQty: line.outQty, inTouched: false } : { inQty: text, inTouched: true }
}

// A new From or To cost center: items picked for that side belong to the old one, so they're
// cleared. Picking the other side's cost center swaps them (items too), so From and To never match.
export function changeSide({ from, to, lines }, side, value) {
  const other = side === 'from' ? to : from
  if (value === other) {
    return {
      from: to,
      to: from,
      lines: lines.map((l) => ({ ...l, fromText: l.toText, fromItem: l.toItem, toText: l.fromText, toItem: l.fromItem })),
    }
  }
  const clear = side === 'from' ? { fromText: '', fromItem: null } : { toText: '', toItem: null }
  return {
    from: side === 'from' ? value : from,
    to: side === 'to' ? value : to,
    lines: lines.map((l) => ({ ...l, ...clear })),
  }
}

// The lines with anything typed or picked; blank lines are ignored.
export const filledLinesOf = (lines) =>
  lines.filter((l) => l.outQty.trim() !== '' || l.inQty.trim() !== '' || l.fromText.trim() !== '' || l.toText.trim() !== '')

export function totals(lines) {
  const filled = filledLinesOf(lines)
  return {
    out: filled.reduce((sum, l) => sum + (Number(l.outQty) || 0), 0),
    in: filled.reduce((sum, l) => sum + (Number(l.inQty) || 0), 0),
  }
}

// How many From items would have a negative balance after the transfer; an item can be on more than one line.
export function negativeCount(lines) {
  const fromAfter = new Map()
  for (const line of filledLinesOf(lines)) {
    if (!line.fromItem) continue
    const before = fromAfter.get(line.fromItem._id) ?? line.fromItem.balance
    fromAfter.set(line.fromItem._id, before - (Number(line.outQty) || 0))
  }
  return [...fromAfter.values()].filter((balance) => balance < 0).length
}

// The form's errors: { sides, date, reference, noLines } and lines: { [line key]: [messages] }.
export function validateTransfer({ from, to, date, reference, lines }) {
  const errors = { lines: {} }
  if (!from || !to || from === to) errors.sides = 'Pick two different cost centers'
  if (!date) errors.date = 'Pick the transfer date'
  if (reference.trim() && !/^\d+$/.test(reference.trim())) errors.reference = 'Type only the number (e.g. 1234)'
  const filled = filledLinesOf(lines)
  for (const line of filled) {
    const lineErrors = []
    if (!isQty(line.outQty)) lineErrors.push('Qty out: whole number, 1 or more')
    if (!isQty(line.inQty)) lineErrors.push('Qty in: whole number, 1 or more')
    if (!line.fromItem) lineErrors.push(line.fromText.trim() ? 'Pick the From item from the list' : 'Pick the From item')
    if (!line.toItem) lineErrors.push(line.toText.trim() ? 'Pick the To item from the list' : 'Pick the To item')
    if (lineErrors.length) errors.lines[line.key] = lineErrors
  }
  if (!filled.length) errors.noLines = 'Enter at least one item to transfer'
  return errors
}

export const isValid = (errors) =>
  !errors.sides && !errors.date && !errors.reference && !errors.noLines && !Object.keys(errors.lines).length
