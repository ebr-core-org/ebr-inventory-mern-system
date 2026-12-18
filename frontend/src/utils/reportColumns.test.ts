import { describe, expect, it } from 'vitest'
import {
  DAILY_REPORT_COLUMNS,
  TRANSACTION_REPORT_COLUMNS,
  readHidden,
  readHiddenWarehouses,
  visibleColumns,
  warehouseReportColumns,
  withHidden,
} from './reportColumns'

const params = (query: string) => new URLSearchParams(query)
const keys = (columns: { key: string }[]) => columns.map((column) => column.key)

describe('readHidden', () => {
  it('reads the hidden columns in report order', () => {
    expect(readHidden(params('hide=category,brand'), DAILY_REPORT_COLUMNS)).toEqual(['brand', 'category'])
  })

  it('ignores unknown and always-shown columns', () => {
    expect(readHidden(params('hide=description,endingBalance,price,brand'), DAILY_REPORT_COLUMNS)).toEqual(['brand'])
    expect(readHidden(params('hide=in'), DAILY_REPORT_COLUMNS)).toEqual([]) // a Transaction Report column only
    expect(readHidden(params('hide=typeDesign'), DAILY_REPORT_COLUMNS)).toEqual([]) // no longer a column; old links may have it
    expect(readHidden(params(''), DAILY_REPORT_COLUMNS)).toEqual([])
  })
})

describe('withHidden', () => {
  it('sets ?hide= and keeps the other params', () => {
    expect(withHidden(params('date=2026-11-20&sort=brand'), ['brand', 'category']).toString()).toBe(
      'date=2026-11-20&sort=brand&hide=brand%2Ccategory',
    )
  })

  it('removes ?hide= when nothing is hidden', () => {
    expect(withHidden(params('date=2026-11-20&hide=brand'), []).toString()).toBe('date=2026-11-20')
  })
})

describe('visibleColumns', () => {
  it('puts the description next to the ending balance once the columns between are hidden', () => {
    const hidden = ['itemId', 'brand', 'category']
    expect(keys(visibleColumns(DAILY_REPORT_COLUMNS, hidden))).toEqual(['description', 'endingBalance', 'lastTransactionDate'])
  })

  it('shows beginning balance and net change only for a range', () => {
    expect(keys(visibleColumns(DAILY_REPORT_COLUMNS, []))).not.toContain('beginningBalance')
    expect(keys(visibleColumns(DAILY_REPORT_COLUMNS, [], { isRange: true }))).toContain('beginningBalance')
  })

  it('shows Count adjustment only when there is one', () => {
    expect(keys(visibleColumns(TRANSACTION_REPORT_COLUMNS, []))).not.toContain('adjust')
    expect(keys(visibleColumns(TRANSACTION_REPORT_COLUMNS, [], { hasAdjust: true }))).toContain('adjust')
  })
})

describe('All Warehouses Balance columns', () => {
  const columns = warehouseReportColumns([
    { value: 'servitek', label: 'Servitek' },
    { value: 'carlota', label: 'Carlota' },
  ])

  it('are the item, a column per warehouse and the total', () => {
    expect(keys(columns)).toEqual(['description', 'category', 'brand', 'servitek', 'carlota', 'total'])
  })

  it('can all be hidden except the description', () => {
    expect(readHiddenWarehouses(params('hide=description,brand,carlota,total,bogus'), columns)).toEqual(['brand', 'carlota', 'total'])
  })

  it('always keep a warehouse: hiding every one hides none', () => {
    expect(readHiddenWarehouses(params('hide=servitek,carlota,brand'), columns)).toEqual(['brand'])
  })
})
