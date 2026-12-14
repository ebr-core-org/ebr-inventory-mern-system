import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, describe, expect, it } from 'vitest'
import api, { cleanParams, setRequestCostCenter } from './client'

afterEach(() => setRequestCostCenter(null))

describe('cleanParams', () => {
  it('drops empty strings, null, undefined and empty lists, keeping 0 and false', () => {
    expect(cleanParams({ search: '', type: 'IN', brand: [], category: ['TIRES'], page: 0, all: false, a: null, b: undefined })).toEqual({
      type: 'IN',
      category: ['TIRES'],
      page: 0,
      all: false,
    })
  })
})

describe('the X-Cost-Center header', () => {
  // The request interceptor, run on its own (no request is sent).
  const prepare = (headers = {}) =>
    (api.interceptors.request.handlers![0].fulfilled({ headers } as InternalAxiosRequestConfig) as InternalAxiosRequestConfig).headers

  it('is the cost center the pages show', () => {
    setRequestCostCenter('carlota')
    expect(prepare()['X-Cost-Center']).toBe('carlota')
  })

  it("keeps a request's own cost center (Stock Transfer searching the other side)", () => {
    setRequestCostCenter('servitek')
    expect(prepare({ 'X-Cost-Center': 'carlota' })['X-Cost-Center']).toBe('carlota')
  })

  it('is left out before a cost center is chosen', () => {
    expect(prepare()).not.toHaveProperty('X-Cost-Center')
  })
})
