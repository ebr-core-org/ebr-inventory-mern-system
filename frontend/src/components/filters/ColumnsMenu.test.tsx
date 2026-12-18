import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import ColumnsMenu from './ColumnsMenu'

const COLUMNS = [
  { key: 'description', label: 'Item description' },
  { key: 'brand', label: 'Brand name' },
  { key: 'category', label: 'Category' },
]

describe('ColumnsMenu', () => {
  it("keeps hidden columns that don't apply right now", async () => {
    const onChange = vi.fn()
    // beginningBalance only applies to a range, so it isn't in COLUMNS for a single day.
    render(<ColumnsMenu columns={COLUMNS} hidden={['beginningBalance']} onChange={onChange} />)
    await userEvent.click(screen.getByRole('button', { name: /Columns/ }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Brand name' }))
    expect([...onChange.mock.lastCall![0]].sort()).toEqual(['beginningBalance', 'brand'])
  })

  it('shows a locked column ticked, and it cannot be unticked', async () => {
    const onChange = vi.fn()
    render(<ColumnsMenu columns={COLUMNS} hidden={[]} lockedKeys={['brand']} onChange={onChange} />)
    await userEvent.click(screen.getByRole('button', { name: /Columns/ }))
    const brand = screen.getByRole('checkbox', { name: 'Brand name' })
    expect(brand).toBeChecked()
    expect(brand).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Category' })).toBeEnabled()
  })
})
