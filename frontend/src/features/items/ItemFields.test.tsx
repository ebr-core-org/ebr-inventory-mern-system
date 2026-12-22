import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { useState } from 'react'
import { beforeEach, expect, it } from 'vitest'
import { server } from '../../../test/server'
import ItemFields from './ItemFields'
import { EMPTY_ITEM_FORM, type ItemForm } from './itemForm'

beforeEach(() => {
  server.use(
    http.get('/api/items/categories', () => HttpResponse.json({ categories: ['TIRES', 'CAR CARE', 'OTHERS'] })),
    http.get('/api/items/brands', () => HttpResponse.json({ brands: ['GOODYEAR'] })),
  )
})

// The fields with a form that keeps what's typed, as Add Item and Edit Item do.
function Fields({ initial = EMPTY_ITEM_FORM }: { initial?: ItemForm }) {
  const [form, setForm] = useState(initial)
  return (
    <>
      <ItemFields form={form} errors={{}} onChange={(name, value) => setForm((f) => ({ ...f, [name]: value }))} />
      <output data-testid="category">{form.category}</output>
    </>
  )
}

it('offers the categories from the server, typed-in ones included', async () => {
  render(<Fields />)
  const select = screen.getByLabelText(/^Category/)
  await screen.findByRole('option', { name: 'CAR CARE' })

  await userEvent.selectOptions(select, 'CAR CARE')

  expect(screen.getByTestId('category')).toHaveTextContent('CAR CARE')
  expect(screen.queryByLabelText(/New category/)).not.toBeInTheDocument()
})

it('switches to a text box to type a new category', async () => {
  render(<Fields />)
  await screen.findByRole('option', { name: 'TIRES' })

  await userEvent.selectOptions(screen.getByLabelText(/^Category/), 'Other – type a category…')
  await userEvent.type(screen.getByLabelText(/New category/), 'wiper blades')

  expect(screen.getByTestId('category')).toHaveTextContent('wiper blades')
  expect(screen.getByLabelText(/^Category/)).toHaveValue('__type__')
})

it('shows a category that is not in the list in the text box', async () => {
  render(<Fields initial={{ ...EMPTY_ITEM_FORM, category: 'WIPER BLADES' }} />)
  await screen.findByRole('option', { name: 'TIRES' })

  expect(screen.getByLabelText(/New category/)).toHaveValue('WIPER BLADES')
})

it('picks a listed category whatever its case', async () => {
  render(<Fields initial={{ ...EMPTY_ITEM_FORM, category: 'car care' }} />)
  await screen.findByRole('option', { name: 'TIRES' })

  expect(screen.getByLabelText(/^Category/)).toHaveValue('CAR CARE')
  expect(screen.queryByLabelText(/New category/)).not.toBeInTheDocument()
})
