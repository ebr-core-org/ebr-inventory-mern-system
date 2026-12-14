import { describe, expect, it } from 'vitest'
import type { Item } from '../../api/types'
import {
  type TransferErrors,
  type TransferForm,
  type TransferLine,
  changeSide,
  emptyLine,
  filledLinesOf,
  inQtyChange,
  isQty,
  isValid,
  negativeCount,
  outQtyChange,
  totals,
  validateTransfer,
} from './transferLines'

// Just the item fields the rules read.
const tube = { _id: 't1', itemId: 'ITM-00001', balance: 5 } as Item
const tube2 = { _id: 't2', itemId: 'ITM-00002', balance: 0 } as Item
const tire = { _id: 'r1', itemId: 'ITM-00003', balance: 10 } as Item
const line = (changes?: Partial<TransferLine>): TransferLine => ({ ...emptyLine(), ...changes })
const picked = (changes?: Partial<TransferLine>) => line({ outQty: '1', inQty: '1', fromText: 'TUBE', fromItem: tube, toText: 'TUBE', toItem: tube2, ...changes })

describe('a new line', () => {
  it('is empty, with its own key', () => {
    const a = emptyLine()
    const b = emptyLine()
    expect(a).toMatchObject({ outQty: '', inQty: '', inTouched: false, fromItem: null, toItem: null })
    expect(a.key).not.toBe(b.key)
  })
})

describe('isQty', () => {
  it.each([
    ['1', true],
    [' 12 ', true],
    ['0', false],
    ['-1', false],
    ['1.5', false],
    ['', false],
    ['  ', false],
    ['abc', false],
  ])('%j → %s', (text, ok) => {
    expect(isQty(text)).toBe(ok)
  })
})

describe('Qty in follows Qty out until it is typed', () => {
  it('copies Qty out into Qty in', () => {
    expect(outQtyChange(line(), '4')).toEqual({ outQty: '4', inQty: '4' })
  })

  it('stops copying once Qty in was typed (1 box out, 12 pcs in)', () => {
    const typed = line({ outQty: '1', ...inQtyChange(line({ outQty: '1' }), '12') })
    expect(typed).toMatchObject({ inQty: '12', inTouched: true })
    expect(outQtyChange(typed, '2')).toEqual({ outQty: '2' })
  })

  it('follows Qty out again when Qty in is cleared', () => {
    expect(inQtyChange(line({ outQty: '3', inQty: '12', inTouched: true }), ' ')).toEqual({ inQty: '3', inTouched: false })
  })
})

describe('changing From or To', () => {
  const state: Pick<TransferForm, 'from' | 'to' | 'lines'> = { from: 'servitek', to: 'carlota', lines: [picked({ outQty: '2' })] }

  it("clears the items on that side, which belong to the old cost center", () => {
    const next = changeSide(state, 'to', 'repair-shop')
    expect(next).toMatchObject({ from: 'servitek', to: 'repair-shop' })
    expect(next.lines[0]).toMatchObject({ fromItem: tube, toItem: null, toText: '', outQty: '2' })

    const fromChanged = changeSide(state, 'from', 'warehouse-1')
    expect(fromChanged.lines[0]).toMatchObject({ fromItem: null, fromText: '', toItem: tube2 })
  })

  it("swaps From and To, items included, when the other side's cost center is picked", () => {
    const next = changeSide(state, 'from', 'carlota')
    expect(next).toMatchObject({ from: 'carlota', to: 'servitek' })
    expect(next.lines[0]).toMatchObject({ fromItem: tube2, toItem: tube, outQty: '2' })
    expect(changeSide(state, 'to', 'servitek')).toMatchObject({ from: 'carlota', to: 'servitek' })
  })

  it('leaves the current state untouched', () => {
    changeSide(state, 'from', 'carlota')
    expect(state.from).toBe('servitek')
    expect(state.lines[0].fromItem).toBe(tube)
  })
})

describe('totals and the negative stock warning', () => {
  it('only counts lines with something typed or picked', () => {
    expect(filledLinesOf([line(), line({ fromText: 'x' }), line({ outQty: ' ' })])).toHaveLength(1)
  })

  it('adds up Qty out and Qty in, ignoring what is not a number yet', () => {
    expect(totals([picked({ outQty: '1', inQty: '12' }), picked({ outQty: '2', inQty: 'x' }), line()])).toEqual({ out: 3, in: 12 })
  })

  it('counts From items that would go below 0, adding up an item on more than one line', () => {
    expect(negativeCount([picked({ outQty: '3' })])).toBe(0) // 5 - 3
    expect(negativeCount([picked({ outQty: '3' }), picked({ outQty: '3' })])).toBe(1) // 5 - 6, one item
    expect(negativeCount([picked({ outQty: '6' }), picked({ fromItem: tire, outQty: '11' })])).toBe(2)
    expect(negativeCount([line({ outQty: '99' })])).toBe(0) // no item picked
  })
})

describe('validateTransfer', () => {
  const valid: TransferForm = { from: 'servitek', to: 'carlota', date: '2026-11-20', reference: '', lines: [picked()] }

  it('passes a complete transfer, skipping blank lines', () => {
    const errors = validateTransfer({ ...valid, lines: [picked(), line()] })
    expect(errors).toEqual({ lines: {} })
    expect(isValid(errors)).toBe(true)
  })

  it.each<[Partial<TransferForm>, keyof TransferErrors, string]>([
    [{ to: 'servitek' }, 'sides', 'Pick two different cost centers'],
    [{ to: '' }, 'sides', 'Pick two different cost centers'],
    [{ date: '' }, 'date', 'Pick the transfer date'],
    [{ reference: 'No. 12' }, 'reference', 'Type only the number (e.g. 1234)'],
    [{ lines: [line()] }, 'noLines', 'Enter at least one item to transfer'],
  ])('refuses %j', (change, field, message) => {
    const errors = validateTransfer({ ...valid, ...change })
    expect(errors[field]).toBe(message)
    expect(isValid(errors)).toBe(false)
  })

  it('accepts a numeric reference with spaces around it', () => {
    expect(isValid(validateTransfer({ ...valid, reference: ' 1234 ' }))).toBe(true)
  })

  it("lists each line's problems under its key", () => {
    const bad = picked({ outQty: '0', inQty: '1.5', fromItem: null, fromText: 'tub', toItem: null, toText: '' })
    const errors = validateTransfer({ ...valid, lines: [bad] })
    expect(errors.lines[bad.key]).toEqual([
      'Qty out: whole number, 1 or more',
      'Qty in: whole number, 1 or more',
      'Pick the From item from the list',
      'Pick the To item',
    ])
    expect(isValid(errors)).toBe(false)
  })
})
