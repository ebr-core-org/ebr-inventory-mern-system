// The price fields on the Item model (Pricelist FR-1.1).
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const Item = require('../../../src/models/Item') as typeof import('../../../src/models/Item');

const PRICES = ['fleetPrice', 'wholesalePrice', 'srp'];
const item = (fields: Record<string, unknown> = {}) => new Item({ costCenter: 'servitek', code: '2.25-17 TUBE', ...fields });
// The names of the fields that stop the item from being saved.
const invalidFields = (fields: Record<string, unknown>): Promise<string[]> =>
  item(fields)
    .validate()
    .then(() => [], (error) => Object.keys(error.errors));

describe.each(PRICES)('%s', (field) => {
  it.each([0, 1250.5])('accepts %d', async (price) => {
    expect(await invalidFields({ [field]: price })).toEqual([]);
    expect(item({ [field]: price }).get(field)).toBe(price);
  });

  it('can be empty', async () => {
    expect(await invalidFields({ [field]: null })).toEqual([]);
    expect(item({ [field]: null }).get(field)).toBeNull();
  });

  it.each([-1, 'abc'])('refuses %j', async (price) => {
    expect(await invalidFields({ [field]: price })).toEqual([field]);
  });
});

describe.each([
  ['promo', 200],
  ['fitment', 500],
  ['additionalDetails', 1000],
])('%s', (field, limit) => {
  it(`keeps the text as typed, up to ${limit} characters`, async () => {
    expect(item({ [field]: 'Buy 3, get 1 free' }).get(field)).toBe('Buy 3, get 1 free');
    expect(await invalidFields({ [field]: 'x'.repeat(limit) })).toEqual([]);
    expect(await invalidFields({ [field]: 'x'.repeat(limit + 1) })).toEqual([field]);
  });
});
