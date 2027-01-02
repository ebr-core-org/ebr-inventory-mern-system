import { endpoint, int, json, list, obj, pageQueries, path, query, ref, repeatable, type Paths } from './helpers';
import { ITEM_ID, OTHER_ITEM_ID, priceRow } from './samples';

const { fleetPrice, wholesalePrice, srp } = priceRow;
const copy = { _id: ITEM_ID, itemId: priceRow.itemId, typeDesign: priceRow.typeDesign, balance: 40, fleetPrice, wholesalePrice, srp, priceRevision: 2 };

export const pricelistPaths: Paths = {
  '/api/pricelist': {
    get: endpoint({
      tag: 'Pricelist',
      id: 'listPricelist',
      summary: 'List items with their prices',
      who: '`viewPricelist`',
      costCenter: true,
      about: `
One page of the cost center's active items, by item ID, with or without stock. All filters work together.

Each cost center has its own prices, so the same product can cost something else in another one. A price of \`null\` is not set; \`0\` is a real price.`,
      params: [
        query('search', 'Words to find in the item ID, description, brand or type / design. Every word must match, in any order.'),
        repeatable('category', 'Exact category.'),
        repeatable('brand', 'Exact brand. `__NONE__` means items with no brand.'),
        ...pageQueries(25, 100),
      ],
      responses: {
        200: json(
          'One page of items.',
          obj({ items: list(ref('PriceRow')), page: int(), limit: int(), total: int('Matching items on every page.'), totalPages: int('At least 1.') }),
          { items: [priceRow], page: 1, limit: 25, total: 1, totalPages: 1 },
        ),
      },
    }),
  },
  '/api/pricelist/{id}': {
    get: endpoint({
      tag: 'Pricelist',
      id: 'getPricelistItem',
      summary: "Get one item's prices, and the product in every warehouse",
      who: '`viewPricelist`',
      costCenter: true,
      about: `
The item must be an active one of the cost center. \`warehouses\` always lists **every** cost center, also the ones the user isn't assigned to.

The same product in another cost center is the active item with the same description, brand and category. There can be more than one, for example with another type / design.`,
      params: [path('id', "The item's `_id` (not `ITM-00012`).", ITEM_ID)],
      responses: {
        200: json(
          'The item and the product everywhere.',
          obj({ item: ref('PriceDetails'), warehouses: list(ref('WarehousePrices')), totalStock: int('Stock in all warehouses together.') }),
          {
            item: { ...priceRow, additionalDetails: 'Sample details', priceRevision: 2 },
            // Shortened: the real answer lists every cost center.
            warehouses: [
              { costCenter: 'servitek', isCurrent: true, items: [copy] },
              { costCenter: 'carlota', isCurrent: false, items: [{ ...copy, _id: OTHER_ITEM_ID, itemId: 'ITM-00013', balance: 5, srp: 130 }] },
              { costCenter: 'tyrepro', isCurrent: false, items: [] },
            ],
            totalStock: 45,
          },
        ),
      },
      errors: {
        400: { 'Not a valid ID': 'Item is not valid' },
        404: { 'No such active item in this cost center': 'Item not found' },
      },
    }),
  },
};
